/**
 * Security module for Vertebra core.
 *
 * Provides AES-256-GCM encryption utilities and secure token storage
 * for OAuth integration tokens.
 *
 * @module
 */

export { deriveKey, encrypt, decrypt } from './encryption.js';
export type { DerivedKey } from './encryption.js';

export { TokenStore } from './token-store.js';
export type {
  TokenStoreOptions,
  StoreTokenInput,
  DecryptedToken,
} from './token-store.js';
