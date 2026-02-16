/**
 * PKCE (Proof Key for Code Exchange) utilities for OAuth 2.0 public clients.
 *
 * Implements the S256 code challenge method as specified in RFC 7636.
 * Uses only `node:crypto` for all cryptographic operations.
 *
 * @see https://datatracker.ietf.org/doc/html/rfc7636
 * @module
 */

import { randomBytes, createHash } from 'node:crypto';

/**
 * Generates a cryptographically random code verifier string.
 *
 * The verifier is a 43-128 character URL-safe string composed of
 * unreserved characters as defined by RFC 7636 Section 4.1.
 *
 * @returns A random URL-safe code verifier string (64 characters).
 */
export function generateCodeVerifier(): string {
  // 48 random bytes -> 64 base64url characters
  return randomBytes(48)
    .toString('base64url');
}

/**
 * Generates a code challenge from a code verifier using the S256 method.
 *
 * Computes the SHA-256 hash of the verifier and base64url-encodes the result,
 * as specified in RFC 7636 Section 4.2.
 *
 * @param verifier - The code verifier string to hash.
 * @returns The base64url-encoded SHA-256 code challenge.
 */
export async function generateCodeChallenge(verifier: string): Promise<string> {
  const hash = createHash('sha256').update(verifier, 'ascii').digest();
  return hash.toString('base64url');
}
