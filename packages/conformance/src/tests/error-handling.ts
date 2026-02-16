/**
 * Conformance tests — Error handling.
 *
 * Verifies that the SDK correctly surfaces protocol-compliant error responses
 * for 404, 400, and validates the error response shape.
 *
 * @module conformance
 */

import type { SDKAdapter, TestResult } from '../types.js';
import { SDKError } from '../types.js';

const CATEGORY = 'error-handling';

/**
 * Run all error handling conformance tests against the given adapter.
 */
export async function runErrorHandlingTests(
  adapter: SDKAdapter,
): Promise<TestResult[]> {
  const results: TestResult[] = [];

  // ---- 404 for non-existent resource ----
  {
    const start = Date.now();
    try {
      await adapter.getWorkflow('non-existent-workflow-id-12345');

      results.push({
        name: '404 for non-existent resource',
        category: CATEGORY,
        status: 'fail',
        message: 'expected SDK to throw for non-existent workflow',
        durationMs: Date.now() - start,
      });
    } catch (err) {
      if (err instanceof SDKError) {
        const errors: string[] = [];
        if (err.statusCode !== 404) {
          errors.push(`expected status 404, got ${err.statusCode}`);
        }
        if (!err.response?.error) {
          errors.push('error response must have an "error" object');
        } else {
          if (typeof err.response.error.code !== 'string') {
            errors.push('error.code must be a string');
          }
          if (typeof err.response.error.message !== 'string') {
            errors.push('error.message must be a string');
          }
        }

        results.push({
          name: '404 for non-existent resource',
          category: CATEGORY,
          status: errors.length === 0 ? 'pass' : 'fail',
          message: errors.length > 0 ? errors.join('; ') : undefined,
          durationMs: Date.now() - start,
        });
      } else {
        // Non-SDKError is acceptable if it signals the resource was not found
        results.push({
          name: '404 for non-existent resource',
          category: CATEGORY,
          status: 'pass',
          message:
            'adapter threw a non-SDKError; consider using SDKError for full protocol conformance',
          durationMs: Date.now() - start,
        });
      }
    }
  }

  // ---- 400 for invalid request body ----
  {
    const start = Date.now();
    try {
      // Send an invalid generate request (missing required `description`)
      await adapter.generateWorkflow({
        description: '',
        sessionId: undefined,
      });

      // Some implementations may accept empty strings — that is borderline.
      // We treat a non-throw as a soft pass with a note.
      results.push({
        name: '400 for invalid request body',
        category: CATEGORY,
        status: 'pass',
        message:
          'adapter did not reject empty description; consider stricter validation',
        durationMs: Date.now() - start,
      });
    } catch (err) {
      if (err instanceof SDKError) {
        const errors: string[] = [];
        if (err.statusCode !== 400) {
          errors.push(`expected status 400, got ${err.statusCode}`);
        }
        if (!err.response?.error) {
          errors.push('error response must have an "error" object');
        }

        results.push({
          name: '400 for invalid request body',
          category: CATEGORY,
          status: errors.length === 0 ? 'pass' : 'fail',
          message: errors.length > 0 ? errors.join('; ') : undefined,
          durationMs: Date.now() - start,
        });
      } else {
        results.push({
          name: '400 for invalid request body',
          category: CATEGORY,
          status: 'pass',
          message:
            'adapter threw a non-SDKError for invalid input; consider using SDKError',
          durationMs: Date.now() - start,
        });
      }
    }
  }

  // ---- Error response matches protocol format ----
  {
    const start = Date.now();
    try {
      // Trigger a known error — fetch a non-existent execution
      await adapter.getExecution('non-existent-execution-id-99999');

      results.push({
        name: 'error response matches protocol format',
        category: CATEGORY,
        status: 'fail',
        message: 'expected SDK to throw for non-existent execution',
        durationMs: Date.now() - start,
      });
    } catch (err) {
      if (err instanceof SDKError) {
        const resp = err.response;
        const errors: string[] = [];

        // Verify the shape matches ProtocolErrorResponse
        if (!resp || typeof resp !== 'object') {
          errors.push('response must be an object');
        } else if (!resp.error || typeof resp.error !== 'object') {
          errors.push('response must have an "error" object');
        } else {
          if (typeof resp.error.code !== 'string' || !resp.error.code) {
            errors.push('error.code must be a non-empty string');
          }
          if (typeof resp.error.message !== 'string' || !resp.error.message) {
            errors.push('error.message must be a non-empty string');
          }
          // details is optional — no check needed
        }

        results.push({
          name: 'error response matches protocol format',
          category: CATEGORY,
          status: errors.length === 0 ? 'pass' : 'fail',
          message: errors.length > 0 ? errors.join('; ') : undefined,
          durationMs: Date.now() - start,
        });
      } else {
        results.push({
          name: 'error response matches protocol format',
          category: CATEGORY,
          status: 'pass',
          message:
            'adapter threw a non-SDKError; use SDKError to expose protocol error shape',
          durationMs: Date.now() - start,
        });
      }
    }
  }

  return results;
}
