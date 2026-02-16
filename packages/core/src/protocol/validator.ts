/**
 * ProtocolValidator — validates request and response payloads against the
 * Vertebra protocol specification.
 *
 * Performs lightweight structural validation (required fields, types) without
 * a full JSON Schema library dependency.
 *
 * @module protocol
 */

import type { ValidationResult, EndpointDefinition } from './types.js';
import { ProtocolSpecification } from './spec.js';

// ---------------------------------------------------------------------------
// ProtocolValidator
// ---------------------------------------------------------------------------

/**
 * Validates request and response bodies against the protocol specification.
 *
 * @example
 * ```ts
 * const validator = new ProtocolValidator();
 *
 * const result = validator.validateRequest('/workflows', 'POST', {
 *   name: 'My Workflow',
 *   definition: { steps: [] },
 *   userId: 'user-1',
 * });
 * // { valid: true, errors: [] }
 * ```
 */
export class ProtocolValidator {
  readonly #spec: ProtocolSpecification;
  readonly #endpoints: EndpointDefinition[];

  constructor(spec?: ProtocolSpecification) {
    this.#spec = spec ?? new ProtocolSpecification();
    this.#endpoints = this.#spec.getEndpoints();
  }

  /**
   * Validate a request payload against the protocol spec for a given
   * endpoint path and method.
   *
   * @param endpoint - The endpoint path (e.g. `/workflows`, `/workflows/:id`)
   * @param method - HTTP method (e.g. `POST`, `GET`)
   * @param body - The request body to validate
   */
  validateRequest(
    endpoint: string,
    method: string,
    body: unknown,
  ): ValidationResult {
    const ep = this.#findEndpoint(endpoint, method);
    if (!ep) {
      return {
        valid: false,
        errors: [`No endpoint found for ${method} ${endpoint}`],
      };
    }

    // GET/DELETE requests typically have no body
    if (!ep.requestBody) {
      if (method === 'GET' || method === 'DELETE') {
        return { valid: true, errors: [] };
      }
      // POST/PATCH with no defined requestBody — still valid
      return { valid: true, errors: [] };
    }

    return this.#validateAgainstSchema(body, ep.requestBody, 'request');
  }

  /**
   * Validate a response payload against the protocol spec for a given
   * endpoint path and method.
   *
   * @param endpoint - The endpoint path (e.g. `/workflows`, `/workflows/:id`)
   * @param method - HTTP method (e.g. `POST`, `GET`)
   * @param body - The response body to validate
   */
  validateResponse(
    endpoint: string,
    method: string,
    body: unknown,
  ): ValidationResult {
    const ep = this.#findEndpoint(endpoint, method);
    if (!ep) {
      return {
        valid: false,
        errors: [`No endpoint found for ${method} ${endpoint}`],
      };
    }

    return this.#validateAgainstSchema(body, ep.responseBody, 'response');
  }

  // -----------------------------------------------------------------------
  // Private helpers
  // -----------------------------------------------------------------------

  /**
   * Find the endpoint definition matching a given path and method.
   * Supports both exact paths and parameterised paths (`:id` matches any segment).
   */
  #findEndpoint(
    path: string,
    method: string,
  ): EndpointDefinition | undefined {
    const upperMethod = method.toUpperCase();

    // Try exact match first
    const exact = this.#endpoints.find(
      (ep) => ep.method === upperMethod && ep.path === path,
    );
    if (exact) return exact;

    // Try pattern match (replace :param with actual segments)
    const pathParts = path.split('/').filter(Boolean);
    return this.#endpoints.find((ep) => {
      if (ep.method !== upperMethod) return false;
      const epParts = ep.path.split('/').filter(Boolean);
      if (epParts.length !== pathParts.length) return false;
      return epParts.every(
        (part, i) => part.startsWith(':') || part === pathParts[i],
      );
    });
  }

  /**
   * Lightweight structural validation of a value against a JSON-Schema-like
   * object definition.
   */
  #validateAgainstSchema(
    value: unknown,
    schema: Record<string, unknown>,
    context: string,
  ): ValidationResult {
    const errors: string[] = [];

    // If schema specifies type: 'object', the value must be an object
    if (schema.type === 'object') {
      if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) {
        errors.push(`${context} body must be a non-null object`);
        return { valid: false, errors };
      }

      const obj = value as Record<string, unknown>;
      const required = (schema.required as string[]) ?? [];
      const properties = (schema.properties as Record<string, unknown>) ?? {};

      // Check required fields
      for (const field of required) {
        if (obj[field] === undefined || obj[field] === null) {
          errors.push(`${context} missing required field: "${field}"`);
        }
      }

      // Check field types where specified
      for (const [fieldName, fieldSchema] of Object.entries(properties)) {
        if (obj[fieldName] === undefined || obj[fieldName] === null) continue;
        const fs = fieldSchema as Record<string, unknown>;
        if (fs.type === 'string' && typeof obj[fieldName] !== 'string') {
          errors.push(
            `${context} field "${fieldName}" must be a string, got ${typeof obj[fieldName]}`,
          );
        }
        if (fs.type === 'number' && typeof obj[fieldName] !== 'number') {
          errors.push(
            `${context} field "${fieldName}" must be a number, got ${typeof obj[fieldName]}`,
          );
        }
        if (fs.type === 'boolean' && typeof obj[fieldName] !== 'boolean') {
          errors.push(
            `${context} field "${fieldName}" must be a boolean, got ${typeof obj[fieldName]}`,
          );
        }
        if (fs.type === 'array' && !Array.isArray(obj[fieldName])) {
          errors.push(
            `${context} field "${fieldName}" must be an array, got ${typeof obj[fieldName]}`,
          );
        }
        if (
          fs.type === 'object' &&
          (typeof obj[fieldName] !== 'object' || Array.isArray(obj[fieldName]))
        ) {
          errors.push(
            `${context} field "${fieldName}" must be an object, got ${typeof obj[fieldName]}`,
          );
        }

        // Check enum values
        if (fs.enum && Array.isArray(fs.enum)) {
          if (!(fs.enum as unknown[]).includes(obj[fieldName])) {
            errors.push(
              `${context} field "${fieldName}" must be one of: ${(fs.enum as unknown[]).join(', ')}`,
            );
          }
        }
      }
    }

    return { valid: errors.length === 0, errors };
  }
}
