/**
 * API key management for the Vertebra Cloud integration hub.
 *
 * Provides generation, validation, and revocation of API keys used to
 * authenticate requests between the SDK and the hub.
 *
 * Uses an in-memory store by default. Production deployments should use
 * a persistent storage backend.
 *
 * @module
 */

import { randomUUID } from 'node:crypto';
import type { HubAPIKey, APIKeyValidator } from './types.js';

/**
 * Manages API keys for hub authentication.
 *
 * @example
 * ```ts
 * const manager = new APIKeyManager();
 *
 * // Generate a key for a user
 * const apiKey = manager.generateKey('user-123', ['read', 'write']);
 *
 * // Validate the key on incoming requests
 * const validated = manager.validateKey(apiKey.key);
 * if (validated) {
 *   console.log(`Authenticated as ${validated.userId}`);
 * }
 *
 * // Revoke when no longer needed
 * manager.revokeKey(apiKey.key);
 * ```
 */
export class APIKeyManager implements APIKeyValidator {
  /** In-memory store of API keys indexed by the key string. */
  readonly #keys: Map<string, HubAPIKey> = new Map();

  /**
   * Generate a new API key for a user with the given scopes.
   *
   * @param userId - The user this key belongs to.
   * @param scopes - Scopes granted to this key.
   * @param expiresAt - Optional expiration date.
   * @returns The generated API key record.
   */
  generateKey(userId: string, scopes: string[], expiresAt?: Date): HubAPIKey {
    const key = `vbr_${randomUUID().replace(/-/g, '')}`;

    const apiKey: HubAPIKey = {
      key,
      userId,
      scopes,
      expiresAt: expiresAt?.toISOString(),
    };

    this.#keys.set(key, apiKey);
    return apiKey;
  }

  /**
   * Validate an API key and return the associated key info.
   *
   * Returns `null` if the key is not found, has been revoked, or has expired.
   *
   * @param key - The API key string to validate.
   * @returns The API key record, or `null` if invalid.
   */
  validateKey(key: string): HubAPIKey | null {
    const apiKey = this.#keys.get(key);
    if (!apiKey) {
      return null;
    }

    // Check expiration
    if (apiKey.expiresAt) {
      const expiresAt = new Date(apiKey.expiresAt).getTime();
      if (expiresAt <= Date.now()) {
        // Expired — clean up and reject
        this.#keys.delete(key);
        return null;
      }
    }

    return apiKey;
  }

  /**
   * Revoke an API key so it can no longer be used.
   *
   * @param key - The API key string to revoke.
   * @returns `true` if the key was found and revoked, `false` if not found.
   */
  revokeKey(key: string): boolean {
    return this.#keys.delete(key);
  }
}
