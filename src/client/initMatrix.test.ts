import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type * as matrixJsSdk from 'matrix-js-sdk';
import { createClient } from 'matrix-js-sdk';
import {
  SESSION_INDEXEDDB_NAMES,
  clearLocalSessionData,
  deleteOrphanedSessionDatabases,
  logoutStoredSession,
} from './initMatrix';
import { getStoredSession, setStoredSession } from '../app/state/sessions';

vi.mock('matrix-js-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof matrixJsSdk>()),
  createClient: vi.fn(),
}));

type FakeDeleteRequest = {
  onsuccess: (() => void) | null;
  onerror: (() => void) | null;
  onblocked: (() => void) | null;
};

const stubIndexedDB = () => {
  const deleteRequests = new Map<string, FakeDeleteRequest>();
  const deleteDatabase = vi.fn((name: string) => {
    const request: FakeDeleteRequest = { onsuccess: null, onerror: null, onblocked: null };
    deleteRequests.set(name, request);
    return request as unknown as IDBOpenDBRequest;
  });
  Object.defineProperty(window, 'indexedDB', {
    configurable: true,
    value: { deleteDatabase },
  });
  return { deleteDatabase, deleteRequests };
};

const storeSession = () =>
  setStoredSession('token123', 'DEVICE123', '@user:example.com', 'https://matrix.example.com');

const flushPendingCallbacks = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

const createDeferred = () => {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
};

let reloadSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  reloadSpy = vi.fn();
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { reload: reloadSpy },
  });
});

afterEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe('deleteOrphanedSessionDatabases', () => {
  it('with no session, deletes only the session databases and resolves once every delete has settled', async () => {
    const { deleteDatabase, deleteRequests } = stubIndexedDB();
    let isSettled = false;

    const deletion = deleteOrphanedSessionDatabases().then(() => {
      isSettled = true;
    });

    expect(deleteDatabase.mock.calls.map(([name]) => name)).toEqual(SESSION_INDEXEDDB_NAMES);
    const [lastName, ...otherNames] = [...SESSION_INDEXEDDB_NAMES].reverse();
    otherNames.forEach((name) => deleteRequests.get(name)?.onsuccess?.());
    await flushPendingCallbacks();
    expect(isSettled).toBe(false);

    deleteRequests.get(lastName)?.onsuccess?.();
    await deletion;
    expect(isSettled).toBe(true);
  });

  it('with a session, deletes nothing', async () => {
    const { deleteDatabase } = stubIndexedDB();
    storeSession();

    await deleteOrphanedSessionDatabases();

    expect(deleteDatabase).not.toHaveBeenCalled();
  });

  it('resolves when a delete is blocked by another connection', async () => {
    const { deleteRequests } = stubIndexedDB();

    const deletion = deleteOrphanedSessionDatabases();
    const [blockedName, ...otherNames] = SESSION_INDEXEDDB_NAMES;
    deleteRequests.get(blockedName)?.onblocked?.();
    otherNames.forEach((name) => deleteRequests.get(name)?.onsuccess?.());

    await expect(deletion).resolves.toBeUndefined();
  });
});

describe('clearLocalSessionData', () => {
  it('stops the client, clears the session and reloads without deleting IndexedDB', async () => {
    const { deleteDatabase } = stubIndexedDB();
    storeSession();
    const client = { stopClient: vi.fn(), clearStores: vi.fn() };

    await clearLocalSessionData(client as unknown as matrixJsSdk.MatrixClient);

    expect(client.stopClient).toHaveBeenCalled();
    expect(getStoredSession()).toBeUndefined();
    expect(reloadSpy).toHaveBeenCalledOnce();
    expect(deleteDatabase).not.toHaveBeenCalled();
    expect(client.clearStores).not.toHaveBeenCalled();
  });
});

describe('logoutStoredSession', () => {
  const mockCreateClient = vi.mocked(createClient);

  const stubLogoutRequest = () => {
    const logoutRequest = createDeferred();
    const client = { stopClient: vi.fn(), logout: vi.fn(() => logoutRequest.promise) };
    mockCreateClient.mockReturnValue(client as unknown as matrixJsSdk.MatrixClient);
    return { client, logoutRequest };
  };

  it('reloads only after the logout request has settled', async () => {
    storeSession();
    const { client, logoutRequest } = stubLogoutRequest();

    const logout = logoutStoredSession();
    await flushPendingCallbacks();
    expect(client.logout).toHaveBeenCalled();
    expect(reloadSpy).not.toHaveBeenCalled();

    logoutRequest.resolve();
    await logout;
    expect(reloadSpy).toHaveBeenCalledOnce();
    expect(getStoredSession()).toBeUndefined();
  });

  it('still clears the session and reloads when the logout request fails', async () => {
    storeSession();
    const { logoutRequest } = stubLogoutRequest();

    const logout = logoutStoredSession();
    logoutRequest.reject(new Error('M_UNKNOWN_TOKEN'));
    await logout;

    expect(reloadSpy).toHaveBeenCalledOnce();
    expect(getStoredSession()).toBeUndefined();
  });
});
