/**
 * Storage data types for the Vertebra workflow engine.
 */

export type WorkflowStatus = 'draft' | 'active' | 'paused' | 'archived';

export type ExecutionStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'paused';

export interface Workflow {
  id: string;
  userId: string;
  name: string;
  description: string;
  /** Serialized WDL definition */
  definition: string;
  status: WorkflowStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Execution {
  id: string;
  workflowId: string;
  status: ExecutionStatus;
  /** JSON-serialized input data */
  input: string;
  /** JSON-serialized output data, null while running */
  output: string | null;
  /** Error message if failed */
  error: string | null;
  startedAt: string;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExecutionEvent {
  id: string;
  executionId: string;
  /** Event type, e.g. 'step_started', 'step_completed', 'error' */
  type: string;
  /** JSON-serialized event payload */
  payload: string;
  /** ISO 8601 timestamp */
  timestamp: string;
}

export interface PermissionGrant {
  id: string;
  userId: string;
  workflowId: string;
  /** e.g. 'read', 'write', 'execute', 'admin' */
  permission: string;
  grantedBy: string;
  createdAt: string;
}

export interface IntegrationToken {
  id: string;
  userId: string;
  provider: string;
  /** Encrypted access token */
  accessToken: string;
  /** Encrypted refresh token */
  refreshToken: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}
