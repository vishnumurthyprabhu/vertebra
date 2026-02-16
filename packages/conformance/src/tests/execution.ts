/**
 * Conformance tests — Execution operations.
 *
 * Covers: POST /workflows/:id/execute, GET /executions, GET /executions/:id
 *
 * @module conformance
 */

import type { SDKAdapter, TestResult } from '../types.js';

const CATEGORY = 'execution';

/**
 * Run all execution conformance tests against the given adapter.
 */
export async function runExecutionTests(
  adapter: SDKAdapter,
): Promise<TestResult[]> {
  const results: TestResult[] = [];

  // Create a workflow to execute against
  const workflow = await adapter.createWorkflow({
    name: 'Execution Test Workflow',
    definition: { steps: [{ id: 'step-1', type: 'noop' }] },
    userId: 'user-1',
  });

  // ---- Execute a workflow ----
  {
    const start = Date.now();
    try {
      const execution = await adapter.executeWorkflow(workflow.id, {
        triggerData: { key: 'value' },
      });

      const errors: string[] = [];
      if (typeof execution.id !== 'string' || !execution.id) {
        errors.push('id must be a non-empty string');
      }
      if (execution.workflowId !== workflow.id) {
        errors.push(
          `workflowId must be "${workflow.id}", got "${execution.workflowId}"`,
        );
      }
      if (typeof execution.status !== 'string') {
        errors.push('status must be a string');
      }
      if (typeof execution.startedAt !== 'string') {
        errors.push('startedAt must be a string');
      }

      results.push({
        name: 'execute a workflow',
        category: CATEGORY,
        status: errors.length === 0 ? 'pass' : 'fail',
        message: errors.length > 0 ? errors.join('; ') : undefined,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      results.push({
        name: 'execute a workflow',
        category: CATEGORY,
        status: 'fail',
        message: `unexpected error: ${(err as Error).message}`,
        durationMs: Date.now() - start,
      });
    }
  }

  // ---- List executions with filter ----
  {
    const start = Date.now();
    try {
      const list = await adapter.listExecutions({
        workflowId: workflow.id,
        limit: 10,
        offset: 0,
      });

      const errors: string[] = [];
      if (!Array.isArray(list.data)) errors.push('data must be an array');
      if (typeof list.total !== 'number') errors.push('total must be a number');
      if (typeof list.limit !== 'number') errors.push('limit must be a number');
      if (typeof list.offset !== 'number') errors.push('offset must be a number');
      if (list.data.length === 0) {
        errors.push('expected at least one execution after executing workflow');
      }

      results.push({
        name: 'list executions with filter',
        category: CATEGORY,
        status: errors.length === 0 ? 'pass' : 'fail',
        message: errors.length > 0 ? errors.join('; ') : undefined,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      results.push({
        name: 'list executions with filter',
        category: CATEGORY,
        status: 'fail',
        message: `unexpected error: ${(err as Error).message}`,
        durationMs: Date.now() - start,
      });
    }
  }

  // ---- Get execution with events ----
  {
    const start = Date.now();
    try {
      // Get the execution we created above
      const listResult = await adapter.listExecutions({
        workflowId: workflow.id,
        limit: 1,
      });
      const execId = listResult.data[0]?.id;

      if (!execId) {
        results.push({
          name: 'get execution with events',
          category: CATEGORY,
          status: 'fail',
          message: 'no execution found to fetch',
          durationMs: Date.now() - start,
        });
      } else {
        const execution = await adapter.getExecution(execId);

        const errors: string[] = [];
        if (execution.id !== execId) {
          errors.push(`expected id "${execId}", got "${execution.id}"`);
        }
        if (!Array.isArray(execution.events)) {
          errors.push('events must be an array');
        }
        if (typeof execution.workflowId !== 'string') {
          errors.push('workflowId must be a string');
        }
        if (typeof execution.status !== 'string') {
          errors.push('status must be a string');
        }

        results.push({
          name: 'get execution with events',
          category: CATEGORY,
          status: errors.length === 0 ? 'pass' : 'fail',
          message: errors.length > 0 ? errors.join('; ') : undefined,
          durationMs: Date.now() - start,
        });
      }
    } catch (err) {
      results.push({
        name: 'get execution with events',
        category: CATEGORY,
        status: 'fail',
        message: `unexpected error: ${(err as Error).message}`,
        durationMs: Date.now() - start,
      });
    }
  }

  return results;
}
