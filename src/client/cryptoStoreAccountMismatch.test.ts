import { describe, it, expect } from 'vitest';
import {
  DeviceId,
  initAsync,
  OlmMachine,
  StoreHandle,
  UserId,
} from '@matrix-org/matrix-sdk-crypto-wasm';
import { checkIsCryptoStoreAccountMismatchError } from './cryptoStoreAccountMismatch';

describe('crypto store account mismatch', () => {
  it('recognizes the error the crypto SDK throws when the store belongs to another device', async () => {
    await initAsync();
    const userId = '@alice:example.org';
    const memoryStore = await StoreHandle.open(undefined, undefined);
    const firstMachine = await OlmMachine.initFromStore(
      new UserId(userId),
      new DeviceId('DEVICEONE'),
      memoryStore
    );
    firstMachine.close();

    const secondInit = OlmMachine.initFromStore(
      new UserId(userId),
      new DeviceId('DEVICETWO'),
      memoryStore
    );

    await expect(secondInit).rejects.toSatisfy(checkIsCryptoStoreAccountMismatchError);
  });
});
