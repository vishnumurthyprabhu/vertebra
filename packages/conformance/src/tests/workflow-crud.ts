/**
 * Conformance tests — Workflow CRUD operations.
 *
 * Covers: POST /workflows, GET /workflows, GET /workflows/:id,
 *         PATCH /workflows/:id, DELETE /workflows/:id
 *
 * @module conformance
 */

import type { SDKAdapter, TestResult } from '../types.js';
import { SDKError } from '../types.js';

const CATEGORY = 'workflow-crud';

/**
 * Run all workflow CRUD conformance tests against the given adapter.
 */
export async function runWorkflowCrudTests(
  adapter: SDKAdapter,
): Promise<TestResult[]> {
  const results: TestResult[] = [];

  // ---- Create workflow with valid data ----
  {
    const start = Date.now();
    try {
      const workflow = await adapter.createWorkflow({
        name: 'Test Workflow',
        description: 'A test workflow',
        definition: { steps: [] },
        userId: 'user-1',
      });

      const errors: string[] = [];
      if (typeof workflow.id !== 'string' || !workflow.id) {
        errors.push('id must be a non-empty string');
      }
      if (workflow.name !== 'Test Workflow') {
        errors.push(`expected name "Test Workflow", got "${workflow.name}"`);
      }
      if (typeof workflow.userId !== 'string') {
        errors.push('userId must be a string');
      }
      if (typeof workflow.createdAt !== 'string') {
        errors.push('createdAt must be a string');
      }
      if (typeof workflow.updatedAt !== 'string') {
        errors.push('updatedAt must be a string');
      }
      if (!['draft', 'active', 'paused', 'archived'].includes(workflow.status)) {
        errors.push(`status "${workflow.status}" is not a valid status`);
      }

      results.push({
        name: 'create workflow with valid data',
        category: CATEGORY,
        status: errors.length === 0 ? 'pass' : 'fail',
        message: errors.length > 0 ? errors.join('; ') : undefined,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      results.push({
        name: 'create workflow with valid data',
        category: CATEGORY,
        status: 'fail',
        message: `unexpected error: ${(err as Error).message}`,
        durationMs: Date.now() - start,
      });
    }
  }

  // ---- List workflows returns paginated result ----
  {
    const start = Date.now();
    try {
      const list = await adapter.listWorkflows({ limit: 10, offset: 0 });

      const errors: string[] = [];
      if (!Array.isArray(list.data)) errors.push('data must be an array');
      if (typeof list.total !== 'number') errors.push('total must be a number');
      if (typeof list.limit !== 'number') errors.push('limit must be a number');
      if (typeof list.offset !== 'number') errors.push('offset must be a number');

      results.push({
        name: 'list workflows returns paginated result',
        category: CATEGORY,
        status: errors.length === 0 ? 'pass' : 'fail',
        message: errors.length > 0 ? errors.join('; ') : undefined,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      results.push({
        name: 'list workflows returns paginated result',
        category: CATEGORY,
        status: 'fail',
        message: `unexpected error: ${(err as Error).message}`,
        durationMs: Date.now() - start,
      });
    }
  }

  // ---- Get workflow by ID ----
  {
    const start = Date.now();
    try {
      // First create one to get a known ID
      const created = await adapter.createWorkflow({
        name: 'Get Test',
        definition: { steps: [] },
        userId: 'user-1',
      });

      const workflow = await adapter.getWorkflow(created.id);

      const errors: string[] = [];
      if (workflow.id !== created.id) {
        errors.push(`expected id "${created.id}", got "${workflow.id}"`);
      }
      if (typeof workflow.name !== 'string') errors.push('name must be a string');
      if (typeof workflow.status !== 'string') errors.push('status must be a string');

      results.push({
        name: 'get workflow by ID',
        category: CATEGORY,
        status: errors.length === 0 ? 'pass' : 'fail',
        message: errors.length > 0 ? errors.join('; ') : undefined,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      results.push({
        name: 'get workflow by ID',
        category: CATEGORY,
        status: 'fail',
        message: `unexpected error: ${(err as Error).message}`,
        durationMs: Date.now() - start,
      });
    }
  }

  // ---- Update workflow status ----
  {
    const start = Date.now();
    try {
      const created = await adapter.createWorkflow({
        name: 'Update Test',
        definition: { steps: [] },
        userId: 'user-1',
      });

      const updated = await adapter.updateWorkflow(created.id, {
        status: 'active',
      });

      const errors: string[] = [];
      if (updated.id !== created.id) {
        errors.push(`expected id "${created.id}", got "${updated.id}"`);
      }
      if (updated.status !== 'active') {
        errors.push(`expected status "active", got "${updated.status}"`);
      }

      results.push({
        name: 'update workflow status',
        category: CATEGORY,
        status: errors.length === 0 ? 'pass' : 'fail',
        message: errors.length > 0 ? errors.join('; ') : undefined,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      results.push({
        name: 'update workflow status',
        category: CATEGORY,
        status: 'fail',
        message: `unexpected error: ${(err as Error).message}`,
        durationMs: Date.now() - start,
      });
    }
  }

  // ---- Delete workflow ----
  {
    const start = Date.now();
    try {
      const created = await adapter.createWorkflow({
        name: 'Delete Test',
        definition: { steps: [] },
        userId: 'user-1',
      });

      const result = await adapter.deleteWorkflow(created.id);

      const errors: string[] = [];
      if (result.deleted !== true) errors.push('deleted must be true');
      if (result.id !== created.id) {
        errors.push(`expected id "${created.id}", got "${result.id}"`);
      }

      results.push({
        name: 'delete workflow',
        category: CATEGORY,
        status: errors.length === 0 ? 'pass' : 'fail',
        message: errors.length > 0 ? errors.join('; ') : undefined,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      results.push({
        name: 'delete workflow',
        category: CATEGORY,
        status: 'fail',
        message: `unexpected error: ${(err as Error).message}`,
        durationMs: Date.now() - start,
      });
    }
  }

  // ---- Create with missing required fields returns error ----
  {
    const start = Date.now();
    try {
      // Intentionally omit `name` and `definition`
      await adapter.createWorkflow({
        name: '',
        definition: undefined as unknown,
        userId: 'user-1',
      });

      // If we get here without an error, the SDK did not enforce validation
      results.push({
        name: 'create with missing required fields returns error',
        category: CATEGORY,
        status: 'fail',
        message: 'expected SDK to throw for missing required fields',
        durationMs: Date.now() - start,
      });
    } catch (err) {
      if (err instanceof SDKError) {
        const errors: string[] = [];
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
          name: 'create with missing required fields returns error',
          category: CATEGORY,
          status: errors.length === 0 ? 'pass' : 'fail',
          message: errors.length > 0 ? errors.join('; ') : undefined,
          durationMs: Date.now() - start,
        });
      } else {
        // Non-SDKError thrown — still acceptable as long as it threw
        results.push({
          name: 'create with missing required fields returns error',
          category: CATEGORY,
          status: 'pass',
          message: 'adapter threw a non-SDKError; consider using SDKError for protocol conformance',
          durationMs: Date.now() - start,
        });
      }
    }
  }

  return results;
}
