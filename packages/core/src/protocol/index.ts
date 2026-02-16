/**
 * Vertebra protocol specification — machine-readable API surface definition.
 *
 * Provides TypeScript types for all request/response messages, endpoint
 * definitions, OpenAPI spec generation, and request/response validation.
 *
 * @module protocol
 */

export { ProtocolSpecification } from './spec.js';
export { ProtocolValidator } from './validator.js';
export type {
  // Common types
  ProtocolErrorResponse,
  PaginatedResponse,
  PaginationParams,
  AuthHeaders,

  // Resource types
  WorkflowResource,
  ExecutionResource,
  ExecutionEventResource,

  // VertebraRouter request/response types
  CreateWorkflowRequest,
  CreateWorkflowResponse,
  ListWorkflowsQuery,
  ListWorkflowsResponse,
  GetWorkflowResponse,
  UpdateWorkflowRequest,
  UpdateWorkflowResponse,
  DeleteWorkflowResponse,
  ExecuteWorkflowRequest,
  ExecuteWorkflowResponse,
  ListExecutionsQuery,
  ListExecutionsResponse,
  GetExecutionResponse,

  // WorkflowAPIRouter request/response types
  GenerateWorkflowRequest,
  GenerateWorkflowResponse,
  RefineWorkflowRequest,
  RefineWorkflowResponse,
  AcceptDescriptionRequest,
  AcceptDescriptionResponse,
  ListPermissionsQuery,
  ListPermissionsResponse,
  GrantPermissionRequest,
  GrantPermissionResponse,
  RevokePermissionRequest,
  RevokePermissionResponse,
  ListWorkflowExecutionsQuery,
  ListWorkflowExecutionsResponse,

  // IntegrationHubRouter request/response types
  IntegrationInfo,
  HealthCheckResponse,
  ListIntegrationsResponse,
  GetIntegrationResponse,
  OAuthInitiateRequestQuery,
  OAuthInitiateResponseBody,
  OAuthCallbackQuery,
  OAuthCallbackResponseBody,
  OAuthRefreshRequestQuery,
  OAuthRefreshResponse,
  DisconnectRequestQuery,
  DisconnectResponse,

  // Metadata types
  EndpointDefinition,
  ValidationResult,
} from './types.js';
