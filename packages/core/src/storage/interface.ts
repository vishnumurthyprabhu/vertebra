/**
 * StorageAdapter interface for the Vertebra workflow engine.
 *
 * All methods are async to allow future adapters (e.g. PostgreSQL)
 * that require truly asynchronous I/O.
 */

import type {
  Workflow,
  Execution,
  ExecutionEvent,
  PermissionGrant,
} from './types.js';

export interface StorageAdapter {
  // ── Workflow CRUD ──────────────────────────────────────────────

  saveWorkflow(workflow: Workflow): Promise<void>;
  getWorkflow(id: string): Promise<Workflow | null>;
  listWorkflows(userId: string): Promise<Workflow[]>;
  updateWorkflowStatus(id: string, status: string): Promise<void>;
  deleteWorkflow(id: string): Promise<void>;

  // ── Execution tracking ─────────────────────────────────────────

  createExecution(execution: Execution): Promise<void>;
  updateExecution(id: string, update: Partial<Execution>): Promise<void>;
  getExecution(id: string): Promise<Execution | null>;
  listExecutions(workflowId: string): Promise<Execution[]>;

  // ── Event sourcing ─────────────────────────────────────────────

  appendEvent(event: ExecutionEvent): Promise<void>;
  getEvents(executionId: string): Promise<ExecutionEvent[]>;

  // ── Permissions ────────────────────────────────────────────────

  grantPermission(grant: PermissionGrant): Promise<void>;
  checkPermission(
    userId: string,
    workflowId: string,
    permission: string,
  ): Promise<boolean>;
  revokePermission(
    userId: string,
    workflowId: string,
    permission: string,
  ): Promise<void>;
  listPermissions(
    userId: string,
    workflowId: string,
  ): Promise<PermissionGrant[]>;

  // ── Rate limiting ────────────────────────────────────────────

  /**
   * Record a rate-limit event timestamp for a user + workflow.
   *
   * @param userId     - The user performing the action.
   * @param workflowId - The workflow being executed.
   * @param timestamp  - Unix epoch milliseconds when the action occurred.
   */
  recordRateLimitEvent(
    userId: string,
    workflowId: string,
    timestamp: number,
  ): Promise<void>;

  /**
   * Count rate-limit events for a user + workflow within a time window.
   *
   * @param userId     - The user performing the action.
   * @param workflowId - The workflow being executed.
   * @param windowStart - Unix epoch milliseconds for the start of the window.
   * @returns The number of recorded events since `windowStart`.
   */
  countRateLimitEvents(
    userId: string,
    workflowId: string,
    windowStart: number,
  ): Promise<number>;

  /**
   * Get the oldest rate-limit event timestamp for a user + workflow
   * within a time window.
   *
   * @param userId     - The user performing the action.
   * @param workflowId - The workflow being executed.
   * @param windowStart - Unix epoch milliseconds for the start of the window.
   * @returns The oldest timestamp in the window, or null if none.
   */
  getOldestRateLimitEvent(
    userId: string,
    workflowId: string,
    windowStart: number,
  ): Promise<number | null>;

  /**
   * Delete rate-limit events older than a given timestamp.
   * Used for periodic cleanup of stale counters.
   *
   * @param olderThan - Unix epoch milliseconds; events before this are removed.
   */
  cleanupRateLimitEvents(olderThan: number): Promise<void>;

  /**
   * Delete all rate-limit events for a user, a workflow, or both.
   *
   * @param userId     - Optional user filter.
   * @param workflowId - Optional workflow filter.
   */
  resetRateLimitEvents(userId?: string, workflowId?: string): Promise<void>;

  // ── Lifecycle ──────────────────────────────────────────────────

  initialize(): Promise<void>;
  close(): Promise<void>;
}
