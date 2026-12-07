export const CRYPTO_STORE_ACCOUNT_MISMATCH_MESSAGE =
  "the account in the store doesn't match the account in the constructor";

export const checkIsCryptoStoreAccountMismatchError = (error: Error): boolean =>
  error.message.includes(CRYPTO_STORE_ACCOUNT_MISMATCH_MESSAGE);
