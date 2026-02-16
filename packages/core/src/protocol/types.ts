/**
 * Protocol type definitions for the Vertebra engine HTTP API.
 *
 * These types define the wire format for ALL request/response messages across
 * the VertebraRouter, WorkflowAPIRouter, and IntegrationHubRouter endpoints.
 * Non-JS SDKs can use these definitions to generate their own typed clients.
 *
 * @module protocol
 */

// ---------------------------------------------------------------------------
// Common types
// ---------------------------------------------------------------------------

/**
 * Standard error response returned by all endpoints on failure.
 */
export interface ProtocolErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

/**
 * Paginated list response wrapper.
 */
export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

/**
 * Standard pagination query parameters.
 */
export interface PaginationParams {
  limit?: number;
  offset?: number;
}

/**
 * Authentication header specification.
 *
 * All authenticated endpoints require:
 *   Authorization: Bearer <api-key>
 *
 * The API key is validated by the APIKeyManager and resolves to a userId.
 */
export interface AuthHeaders {
  /** Bearer token in the format `Bearer vbr_<key>` */
  authorization: string;
}

// ---------------------------------------------------------------------------
// Workflow resource
// ---------------------------------------------------------------------------

/**
 * Workflow resource as returned by the API.
 */
export interface WorkflowResource {
  id: string;
  userId: string;
  name: string;
  description: string;
  definition: string;
  status: 'draft' | 'active' | 'paused' | 'archived';
  createdAt: string;
  updatedAt: string;
}

/**
 * Execution resource as returned by the API.
 */
export interface ExecutionResource {
  id: string;
  workflowId: string;
  status: string;
  triggerData: Record<string, unknown>;
  result?: unknown;
  error?: string;
  startedAt: string;
  completedAt?: string;
}

/**
 * Execution event resource.
 */
export interface ExecutionEventResource {
  id: string;
  executionId: string;
  type: string;
  stepId?: string;
  data?: unknown;
  timestamp: string;
}

// ---------------------------------------------------------------------------
// VertebraRouter request/response types (8 endpoints)
// ---------------------------------------------------------------------------

// POST /workflows — Create workflow
export interface CreateWorkflowRequest {
  name: string;
  description?: string;
  definition: unknown;
  userId: string;
}

export type CreateWorkflowResponse = WorkflowResource;

// GET /workflows — List workflows
export interface ListWorkflowsQuery extends PaginationParams {
  userId?: string;
}

export interface ListWorkflowsResponse {
  data: WorkflowResource[];
  total: number;
  limit: number;
  offset: number;
}

// GET /workflows/:id — Get workflow
export type GetWorkflowResponse = WorkflowResource;

// PATCH /workflows/:id — Update workflow
export interface UpdateWorkflowRequest {
  name?: string;
  description?: string;
  definition?: unknown;
  status?: 'draft' | 'active' | 'paused' | 'archived';
}

export type UpdateWorkflowResponse = WorkflowResource;

// DELETE /workflows/:id — Delete workflow
export interface DeleteWorkflowResponse {
  deleted: boolean;
  id: string;
}

// POST /workflows/:id/execute — Execute workflow
export interface ExecuteWorkflowRequest {
  triggerData?: Record<string, unknown>;
  userId?: string;
}

export type ExecuteWorkflowResponse = ExecutionResource;

// GET /executions — List executions
export interface ListExecutionsQuery extends PaginationParams {
  workflowId?: string;
}

export interface ListExecutionsResponse {
  data: ExecutionResource[];
  total: number;
  limit: number;
  offset: number;
}

// GET /executions/:id — Get execution
export interface GetExecutionResponse extends ExecutionResource {
  events: ExecutionEventResource[];
}

// ---------------------------------------------------------------------------
// WorkflowAPIRouter request/response types (7 endpoints)
// ---------------------------------------------------------------------------

// POST /workflows/generate — Generate workflow from NL
export interface GenerateWorkflowRequest {
  description: string;
  sessionId?: string;
}

export interface GenerateWorkflowResponse {
  sessionId: string;
  description: unknown;
  state: unknown;
}

// POST /workflows/generate/refine — Refine generated workflow
export interface RefineWorkflowRequest {
  sessionId: string;
  feedback: string;
}

export interface RefineWorkflowResponse {
  sessionId: string;
  description: unknown;
  state: unknown;
}

// POST /workflows/generate/accept — Accept and generate WDL
export interface AcceptDescriptionRequest {
  sessionId: string;
}

export interface AcceptDescriptionResponse {
  sessionId: string;
  wdl: unknown;
  description: unknown;
  state: unknown;
  validation?: {
    valid: boolean;
    stage?: string;
    errors?: unknown[];
  };
}

// GET /workflows/:id/permissions — List permissions
export interface ListPermissionsQuery {
  userId?: string;
}

export interface ListPermissionsResponse {
  data: unknown[];
  workflowId: string;
}

// POST /workflows/:id/permissions/grant — Grant permission
export interface GrantPermissionRequest {
  userId: string;
  permission: string;
  grantedBy: string;
}

export type GrantPermissionResponse = unknown;

// POST /workflows/:id/permissions/revoke — Revoke permission
export interface RevokePermissionRequest {
  userId: string;
  permission: string;
}

export interface RevokePermissionResponse {
  revoked: boolean;
  userId: string;
  workflowId: string;
  permission: string;
}

// GET /workflows/:id/executions — List workflow executions
export interface ListWorkflowExecutionsQuery extends PaginationParams {
  /* no extra params */
}

export interface ListWorkflowExecutionsResponse {
  data: ExecutionResource[];
  total: number;
  limit: number;
  offset: number;
  workflowId: string;
}

// ---------------------------------------------------------------------------
// IntegrationHubRouter request/response types (7 endpoints)
// ---------------------------------------------------------------------------

/**
 * Integration info as returned by the hub API.
 */
export interface IntegrationInfo {
  name: string;
  displayName: string;
  description: string;
  icon?: string;
  authType: string;
  scopes: string[];
  connected: boolean;
}

// GET /health — Hub health check
export interface HealthCheckResponse {
  status: string;
  timestamp: string;
}

// GET /integrations — List integrations
export interface ListIntegrationsResponse {
  data: IntegrationInfo[];
}

// GET /integrations/:name — Get integration details
export type GetIntegrationResponse = IntegrationInfo;

// POST /integrations/:name/oauth/initiate — Start OAuth flow
export interface OAuthInitiateRequestQuery {
  userId: string;
}

export interface OAuthInitiateResponseBody {
  authorizationUrl: string;
  state: string;
}

// GET /integrations/:name/oauth/callback — OAuth callback
export interface OAuthCallbackQuery {
  code?: string;
  state?: string;
  error?: string;
}

export interface OAuthCallbackResponseBody {
  success: boolean;
  integrationName: string;
  userId: string;
  error?: string;
}

// POST /integrations/:name/oauth/refresh — Refresh token
export interface OAuthRefreshRequestQuery {
  userId: string;
}

export interface OAuthRefreshResponse {
  success: boolean;
  integrationName: string;
  userId: string;
}

// DELETE /integrations/:name/disconnect — Disconnect integration
export interface DisconnectRequestQuery {
  userId: string;
}

export interface DisconnectResponse {
  success: boolean;
  integrationName: string;
  userId: string;
}

// ---------------------------------------------------------------------------
// Endpoint definition used by ProtocolSpecification
// ---------------------------------------------------------------------------

/**
 * Describes a single API endpoint in the Vertebra protocol.
 */
export interface EndpointDefinition {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  description: string;
  requestBody?: Record<string, unknown>;
  responseBody: Record<string, unknown>;
  auth: 'required' | 'optional' | 'none';
  rateLimit?: {
    requests: number;
    windowMs: number;
  };
}

/**
 * Validation result returned by ProtocolValidator.
 */
export interface ValidationResult {
  valid: boolean;
  errors: string[];
}
