/**
 * AES-256-GCM encryption utilities for securing tokens at rest.
 *
 * Uses Node.js built-in crypto module with PBKDF2 key derivation.
 * Encrypted output format: base64( salt(16) + iv(12) + authTag(16) + ciphertext )
 *
 * @module
 */

import {
  createCipheriv,
  createDecipheriv,
  pbkdf2Sync,
  randomBytes,
} from 'node:crypto';

/** Length constants in bytes. */
const SALT_LENGTH = 16;
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const KEY_LENGTH = 32;
const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_DIGEST = 'sha256';

/**
 * Result of key derivation containing the derived key and the salt used.
 */
export interface DerivedKey {
  /** 32-byte AES-256 key */
  key: Buffer;
  /** 16-byte salt used during derivation */
  salt: Buffer;
}

/**
 * Derives a 256-bit encryption key from a developer-provided secret using PBKDF2.
 *
 * @param secret - The developer-provided secret string.
 * @param salt - Optional 16-byte salt. A random salt is generated if not provided.
 * @returns The derived key and the salt used.
 */
export function deriveKey(secret: string, salt?: Buffer): DerivedKey {
  const actualSalt = salt ?? randomBytes(SALT_LENGTH);
  const key = pbkdf2Sync(
    secret,
    actualSalt,
    PBKDF2_ITERATIONS,
    KEY_LENGTH,
    PBKDF2_DIGEST,
  );
  return { key, salt: actualSalt };
}

/**
 * Encrypts a plaintext string using AES-256-GCM.
 *
 * The returned string is a base64 encoding of:
 *   salt (16 bytes) + iv (12 bytes) + authTag (16 bytes) + ciphertext
 *
 * A unique IV is generated for every encryption call.
 *
 * @param plaintext - The string to encrypt.
 * @param key - A 32-byte AES-256 key (from {@link deriveKey}).
 * @returns Base64-encoded encrypted payload.
 */
export function encrypt(plaintext: string, key: Buffer): string {
  const iv = randomBytes(IV_LENGTH);
  const salt = randomBytes(SALT_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', key, iv);

  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);

  const authTag = cipher.getAuthTag();

  // Pack: salt + iv + authTag + ciphertext
  const packed = Buffer.concat([salt, iv, authTag, encrypted]);
  return packed.toString('base64');
}

/**
 * Decrypts an AES-256-GCM encrypted payload produced by {@link encrypt}.
 *
 * @param encrypted - Base64-encoded encrypted payload.
 * @param key - The same 32-byte AES-256 key used for encryption.
 * @returns The original plaintext string.
 * @throws {Error} If the payload is malformed or authentication fails.
 */
export function decrypt(encrypted: string, key: Buffer): string {
  const packed = Buffer.from(encrypted, 'base64');

  const minLength = SALT_LENGTH + IV_LENGTH + AUTH_TAG_LENGTH;
  if (packed.length < minLength) {
    throw new Error('Encrypted payload is too short');
  }

  let offset = 0;

  // Salt is stored but not used for decryption (key is already derived)
  // const salt = packed.subarray(offset, offset + SALT_LENGTH);
  offset += SALT_LENGTH;

  const iv = packed.subarray(offset, offset + IV_LENGTH);
  offset += IV_LENGTH;

  const authTag = packed.subarray(offset, offset + AUTH_TAG_LENGTH);
  offset += AUTH_TAG_LENGTH;

  const ciphertext = packed.subarray(offset);

  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);

  return decrypted.toString('utf8');
}
