import React from 'react';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { MatrixClient } from 'matrix-js-sdk';
import { ClientRoot, isChunkLoadError } from './ClientRoot';
import { initClient, logoutStoredSession } from '../../../client/initMatrix';
import { CRYPTO_STORE_ACCOUNT_MISMATCH_MESSAGE } from '../../../client/cryptoStoreAccountMismatch';
import { getStoredSession } from '../../state/sessions';
import { checkSessionLockFree, getSessionLock } from '../../utils/sessionLock';
import { checkIsNativeMobileApp } from '../../platform/mobile';

vi.mock('../../../client/initMatrix', () => ({
  initClient: vi.fn(),
  startClient: vi.fn(),
  clearCacheAndReload: vi.fn(),
  logoutClient: vi.fn(),
  logoutStoredSession: vi.fn(),
}));

vi.mock('../../state/sessions', () => ({
  getStoredSession: vi.fn(),
}));

// Render children directly — avoids SpecVersionsLoader making network calls.
vi.mock('./SpecVersions', () => ({
  SpecVersions: ({ children }: { children: React.ReactNode }): React.ReactNode => children,
}));

vi.mock('../../utils/sessionLock', () => ({
  checkSessionLockFree: vi.fn(() => true),
  getSessionLock: vi.fn(async () => true),
}));

vi.mock('../../platform/mobile', () => ({
  checkIsNativeMobileApp: vi.fn(() => false),
}));

const mockInitClient = vi.mocked(initClient);
const mockLogoutStoredSession = vi.mocked(logoutStoredSession);
const mockGetStoredSession = vi.mocked(getStoredSession);
const mockCheckSessionLockFree = vi.mocked(checkSessionLockFree);
const mockGetSessionLock = vi.mocked(getSessionLock);
const mockCheckIsNativeMobileApp = vi.mocked(checkIsNativeMobileApp);

const MOCK_SESSION = {
  baseUrl: 'https://matrix.example.com',
  userId: '@user:example.com',
  deviceId: 'DEVICE123',
  accessToken: 'token123',
  homeserver: 'example.com',
};

describe('isChunkLoadError', () => {
  it('detects the Chrome "Failed to fetch dynamically imported module" message', () => {
    const err = new Error(
      'Failed to fetch dynamically imported module: https://app.example.com/assets/index-D882sB8o.js'
    );
    expect(isChunkLoadError(err)).toBe(true);
  });

  it('detects the Firefox "error loading dynamically imported module" message', () => {
    const err = new Error(
      'error loading dynamically imported module: https://app.example.com/assets/index-D882sB8o.js'
    );
    expect(isChunkLoadError(err)).toBe(true);
  });

  it('does not match a plain network "Failed to fetch" (no module reference)', () => {
    expect(isChunkLoadError(new Error('Failed to fetch'))).toBe(false);
  });

  it('does not match auth or session errors', () => {
    expect(isChunkLoadError(new Error('No session Found!'))).toBe(false);
    expect(isChunkLoadError(new Error('Unknown token'))).toBe(false);
  });

  it('does not match generic runtime errors', () => {
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isChunkLoadError(new Error('Network request failed'))).toBe(false);
  });
});

const CHUNK_ERROR = new Error(
  'Failed to fetch dynamically imported module: https://app.example.com/assets/index-D882sB8o.js'
);
const GENERIC_ERROR = new Error('No session Found!');
const CRYPTO_STORE_ACCOUNT_MISMATCH_ERROR = new Error(
  `${CRYPTO_STORE_ACCOUNT_MISMATCH_MESSAGE}: expected @user:example.com:DEVICEONE, got @user:example.com:DEVICETWO`
);

describe('ClientRoot error dialog', () => {
  let reloadSpy: ReturnType<typeof vi.fn>;
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    reloadSpy = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { reload: reloadSpy },
    });
    mockGetStoredSession.mockReturnValue(MOCK_SESSION as ReturnType<typeof getStoredSession>);
    // ClientRoot logs failed loads via console.error; these tests intentionally
    // reject initClient, so silence the expected noise.
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
    vi.clearAllMocks();
  });

  describe('when initClient fails with a chunk load error', () => {
    beforeEach(() => {
      mockInitClient.mockRejectedValue(CHUNK_ERROR);
    });

    it('shows a chunk-load error message with a reload action', async () => {
      render(<ClientRoot>loaded</ClientRoot>);
      await waitFor(() =>
        expect(screen.getByTestId('client-root-load-error-chunk')).toBeInTheDocument()
      );
      expect(screen.queryByTestId('client-root-load-error-generic')).not.toBeInTheDocument();
      expect(screen.getByTestId('client-root-error-action')).toHaveAttribute(
        'data-variant',
        'reload'
      );
    });

    it('keeps the raw module URL out of the user-facing error text', async () => {
      render(<ClientRoot>loaded</ClientRoot>);
      await waitFor(() =>
        expect(screen.getByTestId('client-root-load-error-chunk')).toBeInTheDocument()
      );
      expect(screen.getByTestId('client-root-error-dialog').textContent).not.toMatch(
        /index-D882sB8o/
      );
    });

    it('calls window.location.reload() when the action button is clicked', async () => {
      render(<ClientRoot>loaded</ClientRoot>);
      await waitFor(() =>
        expect(screen.getByTestId('client-root-error-action')).toBeInTheDocument()
      );

      fireEvent.click(screen.getByTestId('client-root-error-action'));

      expect(reloadSpy).toHaveBeenCalledOnce();
    });
  });

  describe('when initClient fails with a non-chunk error', () => {
    beforeEach(() => {
      mockInitClient.mockRejectedValue(GENERIC_ERROR);
    });

    it('renders a reload action and no logout action', async () => {
      render(<ClientRoot>loaded</ClientRoot>);
      await waitFor(() =>
        expect(screen.getByTestId('client-root-error-action')).toHaveAttribute(
          'data-variant',
          'reload'
        )
      );
      expect(screen.queryByTestId('client-root-logout-action')).not.toBeInTheDocument();
    });

    it('surfaces the original error message to the user', async () => {
      render(<ClientRoot>loaded</ClientRoot>);
      await waitFor(() =>
        expect(screen.getByTestId('client-root-load-error-generic')).toHaveTextContent(
          GENERIC_ERROR.message
        )
      );
    });

    it('calls window.location.reload() when the action button is clicked', async () => {
      render(<ClientRoot>loaded</ClientRoot>);
      await waitFor(() =>
        expect(screen.getByTestId('client-root-error-action')).toBeInTheDocument()
      );

      fireEvent.click(screen.getByTestId('client-root-error-action'));

      expect(reloadSpy).toHaveBeenCalledOnce();
    });
  });

  describe('when initClient fails because the crypto store belongs to another account', () => {
    beforeEach(() => {
      mockInitClient.mockRejectedValue(CRYPTO_STORE_ACCOUNT_MISMATCH_ERROR);
    });

    it('offers logout in place of reload', async () => {
      render(<ClientRoot>loaded</ClientRoot>);
      await waitFor(() =>
        expect(screen.getByTestId('client-root-logout-action')).toBeInTheDocument()
      );
      expect(screen.queryByTestId('client-root-error-action')).not.toBeInTheDocument();
    });

    it('logs out the stored session when the logout action is clicked', async () => {
      render(<ClientRoot>loaded</ClientRoot>);
      await waitFor(() =>
        expect(screen.getByTestId('client-root-logout-action')).toBeInTheDocument()
      );

      fireEvent.click(screen.getByTestId('client-root-logout-action'));

      expect(mockLogoutStoredSession).toHaveBeenCalledOnce();
      expect(reloadSpy).not.toHaveBeenCalled();
    });
  });
});

describe('ClientRoot single-tab session lock', () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mockGetStoredSession.mockReturnValue(MOCK_SESSION as ReturnType<typeof getStoredSession>);
    mockCheckSessionLockFree.mockReset().mockReturnValue(true);
    mockGetSessionLock.mockReset().mockResolvedValue(true);
    mockCheckIsNativeMobileApp.mockReset().mockReturnValue(false);
    mockInitClient.mockReset();
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
    vi.clearAllMocks();
  });

  it('shows the takeover-confirm view and defers initClient until confirmed', async () => {
    mockCheckSessionLockFree.mockReturnValue(false);
    mockInitClient.mockImplementation(() => new Promise<MatrixClient>(() => {}));

    render(<ClientRoot>loaded</ClientRoot>);

    expect(await screen.findByTestId('client-root-takeover-confirm')).toBeInTheDocument();
    expect(mockInitClient).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('client-root-takeover-confirm-action'));

    await waitFor(() => expect(mockInitClient).toHaveBeenCalledTimes(1));
  });

  it('skips the lock on the native mobile app even when a stale lock is held', async () => {
    mockCheckIsNativeMobileApp.mockReturnValue(true);
    mockCheckSessionLockFree.mockReturnValue(false);
    mockInitClient.mockImplementation(() => new Promise<MatrixClient>(() => {}));

    render(<ClientRoot>loaded</ClientRoot>);

    await waitFor(() => expect(mockInitClient).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('client-root-takeover-confirm')).not.toBeInTheDocument();
    expect(mockGetSessionLock).not.toHaveBeenCalled();
  });

  it('stops the client and shows the other-tab view when the lock is taken over', async () => {
    const fakeMx = {
      on: vi.fn(),
      removeListener: vi.fn(),
      stopClient: vi.fn(),
      clientRunning: false,
    };
    let capturedOnNewInstance: (() => void | Promise<void>) | undefined;
    mockGetSessionLock.mockImplementation(async (onNewInstance) => {
      capturedOnNewInstance = onNewInstance;
      return true;
    });
    mockInitClient.mockResolvedValue(fakeMx as unknown as MatrixClient);

    render(<ClientRoot>loaded</ClientRoot>);

    // mx is mounted (its listeners are bound) once initClient resolves and mxRef is set.
    await waitFor(() => expect(fakeMx.on).toHaveBeenCalled());

    await act(async () => {
      await capturedOnNewInstance!();
    });

    expect(await screen.findByTestId('client-root-other-tab-active')).toBeInTheDocument();
    expect(fakeMx.stopClient).toHaveBeenCalledTimes(1);
  });
});
