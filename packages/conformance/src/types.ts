/**
 * Conformance test suite types for the Vertebra SDK.
 *
 * Any SDK implementation must provide an SDKAdapter that satisfies this
 * interface. The conformance runner will exercise every method and verify
 * the responses match the Vertebra protocol specification.
 *
 * @module conformance
 */

import type {
  WorkflowResource,
  ExecutionResource,
  ExecutionEventResource,
  GenerateWorkflowResponse,
  RefineWorkflowResponse,
  AcceptDescriptionResponse,
  ListPermissionsResponse,
  RevokePermissionResponse,
  HealthCheckResponse,
  ListIntegrationsResponse,
  IntegrationInfo,
  OAuthInitiateResponseBody,
  OAuthRefreshResponse,
  DisconnectResponse,
  DeleteWorkflowResponse,
  ProtocolErrorResponse,
} from '@vertebra/core';

// ---------------------------------------------------------------------------
// Paginated response (wire format uses `data` not `items`)
// ---------------------------------------------------------------------------

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  limit: number;
  offset: number;
}

// ---------------------------------------------------------------------------
// SDK Adapter — the contract every SDK must fulfill
// ---------------------------------------------------------------------------

/**
 * The SDKAdapter interface that every Vertebra SDK must implement.
 *
 * Each method maps to a Vertebra protocol endpoint. Error conditions should
 * throw an SDKError (or equivalent) so the conformance runner can inspect
 * the error shape.
 */
export interface SDKAdapter {
  // -- Workflow CRUD (VertebraRouter) --
  createWorkflow(params: {
    name: string;
    description?: string;
    definition: unknown;
    userId: string;
  }): Promise<WorkflowResource>;

  listWorkflows(params?: {
    limit?: number;
    offset?: number;
    userId?: string;
  }): Promise<PaginatedResponse<WorkflowResource>>;

  getWorkflow(id: string): Promise<WorkflowResource>;

  updateWorkflow(
    id: string,
    params: {
      name?: string;
      description?: string;
      definition?: unknown;
      status?: 'draft' | 'active' | 'paused' | 'archived';
    },
  ): Promise<WorkflowResource>;

  deleteWorkflow(id: string): Promise<DeleteWorkflowResponse>;

  // -- Execution (VertebraRouter) --
  executeWorkflow(
    id: string,
    params?: { triggerData?: Record<string, unknown>; userId?: string },
  ): Promise<ExecutionResource>;

  listExecutions(params?: {
    limit?: number;
    offset?: number;
    workflowId?: string;
  }): Promise<PaginatedResponse<ExecutionResource>>;

  getExecution(
    id: string,
  ): Promise<ExecutionResource & { events: ExecutionEventResource[] }>;

  // -- LLM generation (WorkflowAPIRouter) --
  generateWorkflow(params: {
    description: string;
    sessionId?: string;
  }): Promise<GenerateWorkflowResponse>;

  refineWorkflow(params: {
    sessionId: string;
    feedback: string;
  }): Promise<RefineWorkflowResponse>;

  acceptDescription(params: {
    sessionId: string;
  }): Promise<AcceptDescriptionResponse>;

  // -- Permissions (WorkflowAPIRouter) --
  listPermissions(
    workflowId: string,
    params?: { userId?: string },
  ): Promise<ListPermissionsResponse>;

  grantPermission(
    workflowId: string,
    params: { userId: string; permission: string; grantedBy: string },
  ): Promise<unknown>;

  revokePermission(
    workflowId: string,
    params: { userId: string; permission: string },
  ): Promise<RevokePermissionResponse>;

  // -- Integration hub (IntegrationHubRouter) --
  healthCheck(): Promise<HealthCheckResponse>;

  listIntegrations(): Promise<ListIntegrationsResponse>;

  getIntegration(name: string): Promise<IntegrationInfo>;

  initiateOAuth(
    name: string,
    params: { userId: string },
  ): Promise<OAuthInitiateResponseBody>;

  refreshOAuth(
    name: string,
    params: { userId: string },
  ): Promise<OAuthRefreshResponse>;

  disconnectIntegration(
    name: string,
    params: { userId: string },
  ): Promise<DisconnectResponse>;
}

// ---------------------------------------------------------------------------
// Test result types
// ---------------------------------------------------------------------------

export type TestStatus = 'pass' | 'fail' | 'skip';

export interface TestResult {
  name: string;
  category: string;
  status: TestStatus;
  message?: string;
  durationMs: number;
}

/**
 * Error thrown by SDK adapters to represent protocol error responses.
 * The conformance tests inspect the `response` field for error shape checks.
 */
export class SDKError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly response: ProtocolErrorResponse,
  ) {
    super(message);
    this.name = 'SDKError';
  }
}
