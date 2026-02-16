/**
 * Conformance tests — Integration Hub operations.
 *
 * Covers: GET /health, GET /integrations, GET /integrations/:name,
 *         POST /integrations/:name/oauth/initiate,
 *         POST /integrations/:name/oauth/refresh,
 *         DELETE /integrations/:name/disconnect
 *
 * @module conformance
 */

import type { SDKAdapter, TestResult } from '../types.js';

const CATEGORY = 'integrations';

/**
 * Run all integration hub conformance tests against the given adapter.
 */
export async function runIntegrationTests(
  adapter: SDKAdapter,
): Promise<TestResult[]> {
  const results: TestResult[] = [];

  // ---- Health check returns ok ----
  {
    const start = Date.now();
    try {
      const result = await adapter.healthCheck();

      const errors: string[] = [];
      if (typeof result.status !== 'string') {
        errors.push('status must be a string');
      }
      if (typeof result.timestamp !== 'string') {
        errors.push('timestamp must be a string');
      }

      results.push({
        name: 'health check returns ok',
        category: CATEGORY,
        status: errors.length === 0 ? 'pass' : 'fail',
        message: errors.length > 0 ? errors.join('; ') : undefined,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      results.push({
        name: 'health check returns ok',
        category: CATEGORY,
        status: 'fail',
        message: `unexpected error: ${(err as Error).message}`,
        durationMs: Date.now() - start,
      });
    }
  }

  // ---- List integrations ----
  {
    const start = Date.now();
    try {
      const result = await adapter.listIntegrations();

      const errors: string[] = [];
      if (!Array.isArray(result.data)) {
        errors.push('data must be an array');
      }

      results.push({
        name: 'list integrations',
        category: CATEGORY,
        status: errors.length === 0 ? 'pass' : 'fail',
        message: errors.length > 0 ? errors.join('; ') : undefined,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      results.push({
        name: 'list integrations',
        category: CATEGORY,
        status: 'fail',
        message: `unexpected error: ${(err as Error).message}`,
        durationMs: Date.now() - start,
      });
    }
  }

  // ---- Get integration details ----
  {
    const start = Date.now();
    try {
      const result = await adapter.getIntegration('slack');

      const errors: string[] = [];
      if (typeof result.name !== 'string') {
        errors.push('name must be a string');
      }
      if (typeof result.displayName !== 'string') {
        errors.push('displayName must be a string');
      }
      if (typeof result.description !== 'string') {
        errors.push('description must be a string');
      }
      if (typeof result.authType !== 'string') {
        errors.push('authType must be a string');
      }
      if (!Array.isArray(result.scopes)) {
        errors.push('scopes must be an array');
      }
      if (typeof result.connected !== 'boolean') {
        errors.push('connected must be a boolean');
      }

      results.push({
        name: 'get integration details',
        category: CATEGORY,
        status: errors.length === 0 ? 'pass' : 'fail',
        message: errors.length > 0 ? errors.join('; ') : undefined,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      results.push({
        name: 'get integration details',
        category: CATEGORY,
        status: 'fail',
        message: `unexpected error: ${(err as Error).message}`,
        durationMs: Date.now() - start,
      });
    }
  }

  // ---- OAuth flow: initiate ----
  {
    const start = Date.now();
    try {
      const result = await adapter.initiateOAuth('slack', {
        userId: 'user-1',
      });

      const errors: string[] = [];
      if (typeof result.authorizationUrl !== 'string') {
        errors.push('authorizationUrl must be a string');
      }
      if (typeof result.state !== 'string') {
        errors.push('state must be a string');
      }

      results.push({
        name: 'OAuth flow: initiate',
        category: CATEGORY,
        status: errors.length === 0 ? 'pass' : 'fail',
        message: errors.length > 0 ? errors.join('; ') : undefined,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      results.push({
        name: 'OAuth flow: initiate',
        category: CATEGORY,
        status: 'fail',
        message: `unexpected error: ${(err as Error).message}`,
        durationMs: Date.now() - start,
      });
    }
  }

  // ---- OAuth flow: refresh ----
  {
    const start = Date.now();
    try {
      const result = await adapter.refreshOAuth('slack', {
        userId: 'user-1',
      });

      const errors: string[] = [];
      if (typeof result.success !== 'boolean') {
        errors.push('success must be a boolean');
      }
      if (typeof result.integrationName !== 'string') {
        errors.push('integrationName must be a string');
      }
      if (typeof result.userId !== 'string') {
        errors.push('userId must be a string');
      }

      results.push({
        name: 'OAuth flow: refresh',
        category: CATEGORY,
        status: errors.length === 0 ? 'pass' : 'fail',
        message: errors.length > 0 ? errors.join('; ') : undefined,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      results.push({
        name: 'OAuth flow: refresh',
        category: CATEGORY,
        status: 'fail',
        message: `unexpected error: ${(err as Error).message}`,
        durationMs: Date.now() - start,
      });
    }
  }

  // ---- OAuth flow: disconnect ----
  {
    const start = Date.now();
    try {
      const result = await adapter.disconnectIntegration('slack', {
        userId: 'user-1',
      });

      const errors: string[] = [];
      if (typeof result.success !== 'boolean') {
        errors.push('success must be a boolean');
      }
      if (typeof result.integrationName !== 'string') {
        errors.push('integrationName must be a string');
      }
      if (typeof result.userId !== 'string') {
        errors.push('userId must be a string');
      }

      results.push({
        name: 'OAuth flow: disconnect',
        category: CATEGORY,
        status: errors.length === 0 ? 'pass' : 'fail',
        message: errors.length > 0 ? errors.join('; ') : undefined,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      results.push({
        name: 'OAuth flow: disconnect',
        category: CATEGORY,
        status: 'fail',
        message: `unexpected error: ${(err as Error).message}`,
        durationMs: Date.now() - start,
      });
    }
  }

  return results;
}
