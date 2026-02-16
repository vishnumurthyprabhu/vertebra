// Package vertebra provides a Go client for the Vertebra HTTP API.
//
// These types mirror the wire format defined in the TypeScript protocol
// specification. All JSON tags use camelCase to match the server responses.
package vertebra

import "encoding/json"

// PaginatedResponse is a standard paginated list response wrapper.
type PaginatedResponse[T any] struct {
	Data   []T   `json:"data"`
	Total  int64 `json:"total"`
	Limit  int64 `json:"limit"`
	Offset int64 `json:"offset"`
}

// WorkflowResource represents a workflow as returned by the API.
type WorkflowResource struct {
	ID          string `json:"id"`
	UserID      string `json:"userId"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Definition  string `json:"definition"`
	Status      string `json:"status"`
	CreatedAt   string `json:"createdAt"`
	UpdatedAt   string `json:"updatedAt"`
}

// ExecutionResource represents an execution as returned by the API.
type ExecutionResource struct {
	ID          string  `json:"id"`
	WorkflowID  string  `json:"workflowId"`
	Status      string  `json:"status"`
	Input       string  `json:"input"`
	Output      *string `json:"output,omitempty"`
	Error       *string `json:"error,omitempty"`
	StartedAt   string  `json:"startedAt"`
	CompletedAt *string `json:"completedAt,omitempty"`
	CreatedAt   string  `json:"createdAt"`
	UpdatedAt   string  `json:"updatedAt"`
}

// ExecutionEventResource represents an execution event.
type ExecutionEventResource struct {
	ID          string `json:"id"`
	ExecutionID string `json:"executionId"`
	Type        string `json:"type"`
	Payload     string `json:"payload"`
	Timestamp   string `json:"timestamp"`
}

// ---------------------------------------------------------------------------
// VertebraRouter request/response types (8 endpoints)
// ---------------------------------------------------------------------------

// CreateWorkflowRequest is the body for POST /workflows.
type CreateWorkflowRequest struct {
	Name        string          `json:"name"`
	Description *string         `json:"description,omitempty"`
	Definition  json.RawMessage `json:"definition"`
	UserID      string          `json:"userId"`
}

// ListWorkflowsQuery contains query parameters for GET /workflows.
type ListWorkflowsQuery struct {
	UserID *string `json:"userId,omitempty"`
	Limit  *int64  `json:"limit,omitempty"`
	Offset *int64  `json:"offset,omitempty"`
}

// ListWorkflowsResponse is the response for GET /workflows.
type ListWorkflowsResponse = PaginatedResponse[WorkflowResource]

// UpdateWorkflowRequest is the body for PATCH /workflows/:id.
type UpdateWorkflowRequest struct {
	Name        *string          `json:"name,omitempty"`
	Description *string          `json:"description,omitempty"`
	Definition  *json.RawMessage `json:"definition,omitempty"`
	Status      *string          `json:"status,omitempty"`
}

// DeleteWorkflowResponse is the response for DELETE /workflows/:id.
type DeleteWorkflowResponse struct {
	Deleted bool   `json:"deleted"`
	ID      string `json:"id"`
}

// ExecuteWorkflowRequest is the body for POST /workflows/:id/execute.
type ExecuteWorkflowRequest struct {
	TriggerData json.RawMessage `json:"triggerData,omitempty"`
	UserID      *string         `json:"userId,omitempty"`
}

// ListExecutionsQuery contains query parameters for GET /executions.
type ListExecutionsQuery struct {
	WorkflowID *string `json:"workflowId,omitempty"`
	Limit      *int64  `json:"limit,omitempty"`
	Offset     *int64  `json:"offset,omitempty"`
}

// ListExecutionsResponse is the response for GET /executions.
type ListExecutionsResponse = PaginatedResponse[ExecutionResource]

// GetExecutionResponse is the response for GET /executions/:id, including events.
type GetExecutionResponse struct {
	ID          string                   `json:"id"`
	WorkflowID  string                   `json:"workflowId"`
	Status      string                   `json:"status"`
	Input       string                   `json:"input"`
	Output      *string                  `json:"output,omitempty"`
	Error       *string                  `json:"error,omitempty"`
	StartedAt   string                   `json:"startedAt"`
	CompletedAt *string                  `json:"completedAt,omitempty"`
	CreatedAt   string                   `json:"createdAt"`
	UpdatedAt   string                   `json:"updatedAt"`
	Events      []ExecutionEventResource `json:"events"`
}

// ---------------------------------------------------------------------------
// WorkflowAPIRouter request/response types (7 endpoints)
// ---------------------------------------------------------------------------

// GenerateWorkflowRequest is the body for POST /workflows/generate.
type GenerateWorkflowRequest struct {
	Description string  `json:"description"`
	SessionID   *string `json:"sessionId,omitempty"`
}

// GenerateWorkflowResponse is the response for POST /workflows/generate.
type GenerateWorkflowResponse struct {
	SessionID   string          `json:"sessionId"`
	Description json.RawMessage `json:"description"`
	State       json.RawMessage `json:"state"`
}

// RefineWorkflowRequest is the body for POST /workflows/generate/refine.
type RefineWorkflowRequest struct {
	SessionID string `json:"sessionId"`
	Feedback  string `json:"feedback"`
}

// RefineWorkflowResponse is the response for POST /workflows/generate/refine.
type RefineWorkflowResponse struct {
	SessionID   string          `json:"sessionId"`
	Description json.RawMessage `json:"description"`
	State       json.RawMessage `json:"state"`
}

// AcceptDescriptionRequest is the body for POST /workflows/generate/accept.
type AcceptDescriptionRequest struct {
	SessionID string `json:"sessionId"`
}

// AcceptValidation represents a validation result within an accept response.
type AcceptValidation struct {
	Valid  bool             `json:"valid"`
	Stage  *string          `json:"stage,omitempty"`
	Errors *json.RawMessage `json:"errors,omitempty"`
}

// AcceptDescriptionResponse is the response for POST /workflows/generate/accept.
type AcceptDescriptionResponse struct {
	SessionID   string            `json:"sessionId"`
	WDL         json.RawMessage   `json:"wdl"`
	Description json.RawMessage   `json:"description"`
	State       json.RawMessage   `json:"state"`
	Validation  *AcceptValidation `json:"validation,omitempty"`
}

// ListPermissionsResponse is the response for GET /workflows/:id/permissions.
type ListPermissionsResponse struct {
	Data       []json.RawMessage `json:"data"`
	WorkflowID string            `json:"workflowId"`
}

// GrantPermissionRequest is the body for POST /workflows/:id/permissions/grant.
type GrantPermissionRequest struct {
	UserID     string `json:"userId"`
	Permission string `json:"permission"`
	GrantedBy  string `json:"grantedBy"`
}

// RevokePermissionRequest is the body for POST /workflows/:id/permissions/revoke.
type RevokePermissionRequest struct {
	UserID     string `json:"userId"`
	Permission string `json:"permission"`
}

// RevokePermissionResponse is the response for POST /workflows/:id/permissions/revoke.
type RevokePermissionResponse struct {
	Revoked    bool   `json:"revoked"`
	UserID     string `json:"userId"`
	WorkflowID string `json:"workflowId"`
	Permission string `json:"permission"`
}

// ListWorkflowExecutionsResponse is the response for GET /workflows/:id/executions.
type ListWorkflowExecutionsResponse struct {
	Data       []ExecutionResource `json:"data"`
	Total      int64               `json:"total"`
	Limit      int64               `json:"limit"`
	Offset     int64               `json:"offset"`
	WorkflowID string              `json:"workflowId"`
}

// ---------------------------------------------------------------------------
// IntegrationHubRouter request/response types (7 endpoints)
// ---------------------------------------------------------------------------

// IntegrationInfo represents an integration as returned by the hub API.
type IntegrationInfo struct {
	Name        string   `json:"name"`
	DisplayName string   `json:"displayName"`
	Description string   `json:"description"`
	Icon        *string  `json:"icon,omitempty"`
	AuthType    string   `json:"authType"`
	Scopes      []string `json:"scopes"`
	Connected   bool     `json:"connected"`
}

// HealthCheckResponse is the response for GET /health.
type HealthCheckResponse struct {
	Status    string `json:"status"`
	Timestamp string `json:"timestamp"`
}

// ListIntegrationsResponse is the response for GET /integrations.
type ListIntegrationsResponse struct {
	Data []IntegrationInfo `json:"data"`
}

// OAuthInitiateResponse is the response for POST /integrations/:name/oauth/initiate.
type OAuthInitiateResponse struct {
	AuthorizationURL string `json:"authorizationUrl"`
	State            string `json:"state"`
}

// OAuthCallbackResponse is the response for GET /integrations/:name/oauth/callback.
type OAuthCallbackResponse struct {
	Success         bool    `json:"success"`
	IntegrationName string  `json:"integrationName"`
	UserID          string  `json:"userId"`
	Error           *string `json:"error,omitempty"`
}

// OAuthRefreshResponse is the response for POST /integrations/:name/oauth/refresh.
type OAuthRefreshResponse struct {
	Success         bool   `json:"success"`
	IntegrationName string `json:"integrationName"`
	UserID          string `json:"userId"`
}

// DisconnectResponse is the response for DELETE /integrations/:name/disconnect.
type DisconnectResponse struct {
	Success         bool   `json:"success"`
	IntegrationName string `json:"integrationName"`
	UserID          string `json:"userId"`
}
