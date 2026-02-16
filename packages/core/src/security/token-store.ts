/**
 * Secure token storage for OAuth integration tokens.
 *
 * Encrypts access_token and refresh_token at rest using AES-256-GCM.
 * Supports expiration checks and automatic refresh buffer detection.
 *
 * @module
 */

import { randomUUID } from 'node:crypto';
import type { IntegrationToken } from '../storage/types.js';
import { deriveKey, encrypt, decrypt } from './encryption.js';

/** Default buffer before expiration to trigger a refresh (5 minutes). */
const DEFAULT_REFRESH_BUFFER_MS = 5 * 60 * 1000;

/**
 * Configuration for the TokenStore.
 */
export interface TokenStoreOptions {
  /** Developer-provided secret used to derive the encryption key. */
  secret: string;
}

/**
 * Input for storing a new integration token.
 */
export interface StoreTokenInput {
  /** The user this token belongs to. */
  userId: string;
  /** The OAuth provider name (e.g. 'google', 'github'). */
  provider: string;
  /** The plaintext OAuth access token. */
  accessToken: string;
  /** The plaintext OAuth refresh token, if available. */
  refreshToken?: string;
  /** When the access token expires. */
  expiresAt?: Date;
}

/**
 * Decrypted token data returned by {@link TokenStore.decrypt}.
 */
export interface DecryptedToken {
  /** The plaintext access token. */
  accessToken: string;
  /** The plaintext refresh token, or null if not stored. */
  refreshToken: string | null;
  /** When the access token expires, or null if not set. */
  expiresAt: Date | null;
}

/**
 * Manages encryption and lifecycle of OAuth integration tokens.
 *
 * Tokens are encrypted using AES-256-GCM with a key derived from the
 * developer-provided secret via PBKDF2. The encrypted tokens are suitable
 * for storage in SQLite or any other persistence layer.
 *
 * @example
 * ```ts
 * const store = new TokenStore({ secret: process.env.TOKEN_SECRET! });
 *
 * // Encrypt and prepare a token record
 * const record = store.store({
 *   userId: 'user-123',
 *   provider: 'github',
 *   accessToken: 'gho_abc123',
 *   refreshToken: 'ghr_xyz789',
 *   expiresAt: new Date(Date.now() + 3600_000),
 * });
 *
 * // Later, decrypt the token
 * const { accessToken, refreshToken } = store.decrypt(record);
 *
 * // Check if refresh is needed
 * if (store.needsRefresh(record)) {
 *   // trigger token refresh flow
 * }
 * ```
 */
export class TokenStore {
  /** Derived encryption key. */
  #key: Buffer;

  /**
   * Creates a new TokenStore instance.
   *
   * @param options - Configuration including the encryption secret.
   * @throws {Error} If the secret is empty or not provided.
   */
  constructor(options: TokenStoreOptions) {
    if (!options.secret || options.secret.length === 0) {
      throw new Error('TokenStore requires a non-empty secret');
    }
    const { key } = deriveKey(options.secret);
    this.#key = key;
  }

  /**
   * Encrypts token values and produces an {@link IntegrationToken} record.
   *
   * The returned record has encrypted accessToken and refreshToken fields
   * suitable for persistence. The caller is responsible for saving the
   * record to storage.
   *
   * @param input - The plaintext token data to encrypt and store.
   * @returns An IntegrationToken record with encrypted token fields.
   */
  store(input: StoreTokenInput): IntegrationToken {
    const now = new Date().toISOString();

    const encryptedAccessToken = encrypt(input.accessToken, this.#key);
    const encryptedRefreshToken = input.refreshToken
      ? encrypt(input.refreshToken, this.#key)
      : null;

    return {
      id: randomUUID(),
      userId: input.userId,
      provider: input.provider,
      accessToken: encryptedAccessToken,
      refreshToken: encryptedRefreshToken,
      expiresAt: input.expiresAt ? input.expiresAt.toISOString() : null,
      createdAt: now,
      updatedAt: now,
    };
  }

  /**
   * Decrypts an IntegrationToken record, returning the plaintext token values.
   *
   * @param token - The IntegrationToken record with encrypted fields.
   * @returns The decrypted access token, refresh token, and expiration date.
   * @throws {Error} If decryption fails (wrong key or corrupted data).
   */
  decrypt(token: IntegrationToken): DecryptedToken {
    const accessToken = decrypt(token.accessToken, this.#key);
    const refreshToken = token.refreshToken
      ? decrypt(token.refreshToken, this.#key)
      : null;
    const expiresAt = token.expiresAt ? new Date(token.expiresAt) : null;

    return { accessToken, refreshToken, expiresAt };
  }

  /**
   * Checks whether the access token has expired.
   *
   * Returns false if no expiration date is set on the token.
   *
   * @param token - The IntegrationToken record to check.
   * @returns True if the token has expired, false otherwise.
   */
  isExpired(token: IntegrationToken): boolean {
    if (!token.expiresAt) {
      return false;
    }
    return new Date(token.expiresAt).getTime() <= Date.now();
  }

  /**
   * Checks whether the access token needs to be refreshed.
   *
   * Returns true if the token will expire within the specified buffer period.
   * Defaults to a 5-minute buffer. Returns false if no expiration date is set.
   *
   * @param token - The IntegrationToken record to check.
   * @param bufferMs - Milliseconds before expiration to trigger refresh (default: 300000 / 5 min).
   * @returns True if the token expires within the buffer period, false otherwise.
   */
  needsRefresh(token: IntegrationToken, bufferMs?: number): boolean {
    if (!token.expiresAt) {
      return false;
    }
    const buffer = bufferMs ?? DEFAULT_REFRESH_BUFFER_MS;
    const expiresAt = new Date(token.expiresAt).getTime();
    return expiresAt <= Date.now() + buffer;
  }
}
