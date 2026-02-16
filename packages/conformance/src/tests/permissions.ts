/**
 * Conformance tests — Permission management.
 *
 * Covers: POST /workflows/:id/permissions/grant,
 *         GET  /workflows/:id/permissions,
 *         POST /workflows/:id/permissions/revoke,
 *         Permission enforcement (unauthorized access)
 *
 * @module conformance
 */

import type { SDKAdapter, TestResult } from '../types.js';
import { SDKError } from '../types.js';

const CATEGORY = 'permissions';

/**
 * Run all permission conformance tests against the given adapter.
 */
export async function runPermissionTests(
  adapter: SDKAdapter,
): Promise<TestResult[]> {
  const results: TestResult[] = [];

  // Create a workflow to manage permissions on
  const workflow = await adapter.createWorkflow({
    name: 'Permission Test Workflow',
    definition: { steps: [] },
    userId: 'owner-1',
  });

  // ---- Grant permission ----
  {
    const start = Date.now();
    try {
      const result = await adapter.grantPermission(workflow.id, {
        userId: 'user-2',
        permission: 'execute',
        grantedBy: 'owner-1',
      });

      // The response shape is flexible per protocol (GrantPermissionResponse = unknown)
      // but it should return something truthy
      const errors: string[] = [];
      if (result === undefined || result === null) {
        errors.push('grant permission must return a non-null response');
      }

      results.push({
        name: 'grant permission',
        category: CATEGORY,
        status: errors.length === 0 ? 'pass' : 'fail',
        message: errors.length > 0 ? errors.join('; ') : undefined,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      results.push({
        name: 'grant permission',
        category: CATEGORY,
        status: 'fail',
        message: `unexpected error: ${(err as Error).message}`,
        durationMs: Date.now() - start,
      });
    }
  }

  // ---- List permissions ----
  {
    const start = Date.now();
    try {
      const result = await adapter.listPermissions(workflow.id);

      const errors: string[] = [];
      if (!Array.isArray(result.data)) {
        errors.push('data must be an array');
      }
      if (result.workflowId !== workflow.id) {
        errors.push(
          `workflowId must be "${workflow.id}", got "${result.workflowId}"`,
        );
      }

      results.push({
        name: 'list permissions',
        category: CATEGORY,
        status: errors.length === 0 ? 'pass' : 'fail',
        message: errors.length > 0 ? errors.join('; ') : undefined,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      results.push({
        name: 'list permissions',
        category: CATEGORY,
        status: 'fail',
        message: `unexpected error: ${(err as Error).message}`,
        durationMs: Date.now() - start,
      });
    }
  }

  // ---- Revoke permission ----
  {
    const start = Date.now();
    try {
      const result = await adapter.revokePermission(workflow.id, {
        userId: 'user-2',
        permission: 'execute',
      });

      const errors: string[] = [];
      if (result.revoked !== true) {
        errors.push('revoked must be true');
      }
      if (result.userId !== 'user-2') {
        errors.push(`expected userId "user-2", got "${result.userId}"`);
      }
      if (result.workflowId !== workflow.id) {
        errors.push(
          `workflowId must be "${workflow.id}", got "${result.workflowId}"`,
        );
      }
      if (result.permission !== 'execute') {
        errors.push(
          `expected permission "execute", got "${result.permission}"`,
        );
      }

      results.push({
        name: 'revoke permission',
        category: CATEGORY,
        status: errors.length === 0 ? 'pass' : 'fail',
        message: errors.length > 0 ? errors.join('; ') : undefined,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      results.push({
        name: 'revoke permission',
        category: CATEGORY,
        status: 'fail',
        message: `unexpected error: ${(err as Error).message}`,
        durationMs: Date.now() - start,
      });
    }
  }

  // ---- Permission enforcement (unauthorized access) ----
  {
    const start = Date.now();
    try {
      // After revoking, listing permissions for the revoked user should
      // return empty or the adapter should enforce permission checks.
      // We test that the SDK properly represents the revoked state.
      const result = await adapter.listPermissions(workflow.id, {
        userId: 'user-2',
      });

      const errors: string[] = [];
      if (!Array.isArray(result.data)) {
        errors.push('data must be an array');
      }
      // After revocation, user-2 should have no permissions
      if (result.data.length > 0) {
        errors.push(
          'expected no permissions for user-2 after revocation, ' +
            `but found ${result.data.length}`,
        );
      }

      results.push({
        name: 'permission enforcement (unauthorized access)',
        category: CATEGORY,
        status: errors.length === 0 ? 'pass' : 'fail',
        message: errors.length > 0 ? errors.join('; ') : undefined,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      // An SDKError with 403 is also acceptable enforcement
      if (err instanceof SDKError && err.statusCode === 403) {
        results.push({
          name: 'permission enforcement (unauthorized access)',
          category: CATEGORY,
          status: 'pass',
          message: 'SDK correctly rejected unauthorized access with 403',
          durationMs: Date.now() - start,
        });
      } else {
        results.push({
          name: 'permission enforcement (unauthorized access)',
          category: CATEGORY,
          status: 'fail',
          message: `unexpected error: ${(err as Error).message}`,
          durationMs: Date.now() - start,
        });
      }
    }
  }

  return results;
}
