package vertebra

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
)

// Client is an HTTP client for the Vertebra API.
//
// It provides typed methods for all 22 Vertebra protocol endpoints across
// the three routers:
//   - VertebraRouter (8): workflow CRUD, execution CRUD
//   - WorkflowAPIRouter (7): generate, refine, accept, permissions, workflow executions
//   - IntegrationHubRouter (7): integrations, OAuth, health
type Client struct {
	baseURL    string
	apiKey     string
	httpClient *http.Client
}

// NewClient creates a new Vertebra API client.
//
// baseURL is the root URL (e.g. "http://localhost:3000/api").
// apiKey is an optional Bearer token (format: "vbr_<key>"). Pass empty string for no auth.
func NewClient(baseURL, apiKey string) *Client {
	return &Client{
		baseURL:    strings.TrimRight(baseURL, "/"),
		apiKey:     apiKey,
		httpClient: &http.Client{},
	}
}

// BaseURL returns the configured base URL.
func (c *Client) BaseURL() string { return c.baseURL }

// APIKey returns the configured API key.
func (c *Client) APIKey() string { return c.apiKey }

func (c *Client) url(path string) string {
	return c.baseURL + path
}

func (c *Client) doRequest(method, path string, body interface{}, query url.Values) ([]byte, int, error) {
	var bodyReader io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return nil, 0, fmt.Errorf("marshal request: %w", err)
		}
		bodyReader = bytes.NewReader(b)
	}

	reqURL := c.url(path)
	if len(query) > 0 {
		reqURL += "?" + query.Encode()
	}

	req, err := http.NewRequest(method, reqURL, bodyReader)
	if err != nil {
		return nil, 0, &ConnectionError{Err: err}
	}

	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if c.apiKey != "" {
		req.Header.Set("Authorization", "Bearer "+c.apiKey)
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, 0, &ConnectionError{Err: err}
	}
	defer resp.Body.Close()

	respBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, resp.StatusCode, &ConnectionError{Err: err}
	}

	if resp.StatusCode >= 400 {
		return nil, resp.StatusCode, parseErrorResponse(resp.StatusCode, respBody)
	}

	return respBody, resp.StatusCode, nil
}

func (c *Client) doJSON(method, path string, body interface{}, query url.Values, result interface{}) error {
	respBody, _, err := c.doRequest(method, path, body, query)
	if err != nil {
		return err
	}
	if result != nil {
		return json.Unmarshal(respBody, result)
	}
	return nil
}

// =======================================================================
// VertebraRouter — 8 endpoints
// =======================================================================

// CreateWorkflow creates a new workflow (POST /workflows).
func (c *Client) CreateWorkflow(req *CreateWorkflowRequest) (*WorkflowResource, error) {
	var result WorkflowResource
	if err := c.doJSON("POST", "/workflows", req, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// ListWorkflows lists workflows with optional filtering (GET /workflows).
func (c *Client) ListWorkflows(query *ListWorkflowsQuery) (*ListWorkflowsResponse, error) {
	q := url.Values{}
	if query != nil {
		if query.UserID != nil {
			q.Set("userId", *query.UserID)
		}
		if query.Limit != nil {
			q.Set("limit", fmt.Sprintf("%d", *query.Limit))
		}
		if query.Offset != nil {
			q.Set("offset", fmt.Sprintf("%d", *query.Offset))
		}
	}
	var result ListWorkflowsResponse
	if err := c.doJSON("GET", "/workflows", nil, q, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// GetWorkflow gets a single workflow by ID (GET /workflows/:id).
func (c *Client) GetWorkflow(id string) (*WorkflowResource, error) {
	var result WorkflowResource
	if err := c.doJSON("GET", fmt.Sprintf("/workflows/%s", id), nil, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// UpdateWorkflow updates a workflow (PATCH /workflows/:id).
func (c *Client) UpdateWorkflow(id string, req *UpdateWorkflowRequest) (*WorkflowResource, error) {
	var result WorkflowResource
	if err := c.doJSON("PATCH", fmt.Sprintf("/workflows/%s", id), req, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// DeleteWorkflow deletes a workflow (DELETE /workflows/:id).
func (c *Client) DeleteWorkflow(id string) (*DeleteWorkflowResponse, error) {
	var result DeleteWorkflowResponse
	if err := c.doJSON("DELETE", fmt.Sprintf("/workflows/%s", id), nil, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// ExecuteWorkflow triggers execution of a workflow (POST /workflows/:id/execute).
func (c *Client) ExecuteWorkflow(id string, req *ExecuteWorkflowRequest) (*ExecutionResource, error) {
	var result ExecutionResource
	if err := c.doJSON("POST", fmt.Sprintf("/workflows/%s/execute", id), req, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// ListExecutions lists executions with optional filtering (GET /executions).
func (c *Client) ListExecutions(query *ListExecutionsQuery) (*ListExecutionsResponse, error) {
	q := url.Values{}
	if query != nil {
		if query.WorkflowID != nil {
			q.Set("workflowId", *query.WorkflowID)
		}
		if query.Limit != nil {
			q.Set("limit", fmt.Sprintf("%d", *query.Limit))
		}
		if query.Offset != nil {
			q.Set("offset", fmt.Sprintf("%d", *query.Offset))
		}
	}
	var result ListExecutionsResponse
	if err := c.doJSON("GET", "/executions", nil, q, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// GetExecution gets a single execution with events (GET /executions/:id).
func (c *Client) GetExecution(id string) (*GetExecutionResponse, error) {
	var result GetExecutionResponse
	if err := c.doJSON("GET", fmt.Sprintf("/executions/%s", id), nil, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// =======================================================================
// WorkflowAPIRouter — 7 endpoints
// =======================================================================

// GenerateWorkflow generates a workflow from natural language (POST /workflows/generate).
func (c *Client) GenerateWorkflow(req *GenerateWorkflowRequest) (*GenerateWorkflowResponse, error) {
	var result GenerateWorkflowResponse
	if err := c.doJSON("POST", "/workflows/generate", req, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// RefineWorkflow refines a generated workflow (POST /workflows/generate/refine).
func (c *Client) RefineWorkflow(req *RefineWorkflowRequest) (*RefineWorkflowResponse, error) {
	var result RefineWorkflowResponse
	if err := c.doJSON("POST", "/workflows/generate/refine", req, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// AcceptDescription accepts description and generates WDL (POST /workflows/generate/accept).
func (c *Client) AcceptDescription(req *AcceptDescriptionRequest) (*AcceptDescriptionResponse, error) {
	var result AcceptDescriptionResponse
	if err := c.doJSON("POST", "/workflows/generate/accept", req, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// ListPermissions lists permissions for a workflow (GET /workflows/:id/permissions).
func (c *Client) ListPermissions(workflowID string, userID *string) (*ListPermissionsResponse, error) {
	q := url.Values{}
	if userID != nil {
		q.Set("userId", *userID)
	}
	var result ListPermissionsResponse
	if err := c.doJSON("GET", fmt.Sprintf("/workflows/%s/permissions", workflowID), nil, q, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// GrantPermission grants a permission (POST /workflows/:id/permissions/grant).
func (c *Client) GrantPermission(workflowID string, req *GrantPermissionRequest) (json.RawMessage, error) {
	var result json.RawMessage
	if err := c.doJSON("POST", fmt.Sprintf("/workflows/%s/permissions/grant", workflowID), req, nil, &result); err != nil {
		return nil, err
	}
	return result, nil
}

// RevokePermission revokes a permission (POST /workflows/:id/permissions/revoke).
func (c *Client) RevokePermission(workflowID string, req *RevokePermissionRequest) (*RevokePermissionResponse, error) {
	var result RevokePermissionResponse
	if err := c.doJSON("POST", fmt.Sprintf("/workflows/%s/permissions/revoke", workflowID), req, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// ListWorkflowExecutions lists executions for a specific workflow (GET /workflows/:id/executions).
func (c *Client) ListWorkflowExecutions(workflowID string, limit, offset *int64) (*ListWorkflowExecutionsResponse, error) {
	q := url.Values{}
	if limit != nil {
		q.Set("limit", fmt.Sprintf("%d", *limit))
	}
	if offset != nil {
		q.Set("offset", fmt.Sprintf("%d", *offset))
	}
	var result ListWorkflowExecutionsResponse
	if err := c.doJSON("GET", fmt.Sprintf("/workflows/%s/executions", workflowID), nil, q, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// =======================================================================
// IntegrationHubRouter — 7 endpoints
// =======================================================================

// HealthCheck performs a health check (GET /health).
func (c *Client) HealthCheck() (*HealthCheckResponse, error) {
	var result HealthCheckResponse
	if err := c.doJSON("GET", "/health", nil, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// ListIntegrations lists available integrations (GET /integrations).
func (c *Client) ListIntegrations() (*ListIntegrationsResponse, error) {
	var result ListIntegrationsResponse
	if err := c.doJSON("GET", "/integrations", nil, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// GetIntegration gets integration details (GET /integrations/:name).
func (c *Client) GetIntegration(name string) (*IntegrationInfo, error) {
	var result IntegrationInfo
	if err := c.doJSON("GET", fmt.Sprintf("/integrations/%s", name), nil, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// OAuthInitiate starts an OAuth flow (POST /integrations/:name/oauth/initiate).
func (c *Client) OAuthInitiate(integrationName, userID string) (*OAuthInitiateResponse, error) {
	q := url.Values{}
	q.Set("userId", userID)
	var result OAuthInitiateResponse
	if err := c.doJSON("POST", fmt.Sprintf("/integrations/%s/oauth/initiate", integrationName), nil, q, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// OAuthCallback handles an OAuth callback (GET /integrations/:name/oauth/callback).
func (c *Client) OAuthCallback(integrationName string, code, state, oauthError *string) (*OAuthCallbackResponse, error) {
	q := url.Values{}
	if code != nil {
		q.Set("code", *code)
	}
	if state != nil {
		q.Set("state", *state)
	}
	if oauthError != nil {
		q.Set("error", *oauthError)
	}
	var result OAuthCallbackResponse
	if err := c.doJSON("GET", fmt.Sprintf("/integrations/%s/oauth/callback", integrationName), nil, q, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// OAuthRefresh refreshes an OAuth token (POST /integrations/:name/oauth/refresh).
func (c *Client) OAuthRefresh(integrationName, userID string) (*OAuthRefreshResponse, error) {
	q := url.Values{}
	q.Set("userId", userID)
	var result OAuthRefreshResponse
	if err := c.doJSON("POST", fmt.Sprintf("/integrations/%s/oauth/refresh", integrationName), nil, q, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// DisconnectIntegration disconnects an integration (DELETE /integrations/:name/disconnect).
func (c *Client) DisconnectIntegration(integrationName, userID string) (*DisconnectResponse, error) {
	q := url.Values{}
	q.Set("userId", userID)
	var result DisconnectResponse
	if err := c.doJSON("DELETE", fmt.Sprintf("/integrations/%s/disconnect", integrationName), nil, q, &result); err != nil {
		return nil, err
	}
	return &result, nil
}
