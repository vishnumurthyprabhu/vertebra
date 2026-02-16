package vertebra

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestNewClient(t *testing.T) {
	c := NewClient("http://localhost:3000", "")
	if c.BaseURL() != "http://localhost:3000" {
		t.Errorf("expected base URL http://localhost:3000, got %s", c.BaseURL())
	}
	if c.APIKey() != "" {
		t.Errorf("expected empty API key, got %s", c.APIKey())
	}
}

func TestNewClientTrailingSlash(t *testing.T) {
	c := NewClient("http://localhost:3000/", "vbr_test")
	if c.BaseURL() != "http://localhost:3000" {
		t.Errorf("expected trailing slash stripped, got %s", c.BaseURL())
	}
	if c.APIKey() != "vbr_test" {
		t.Errorf("expected vbr_test, got %s", c.APIKey())
	}
}

func newTestServer(handler http.HandlerFunc) (*httptest.Server, *Client) {
	ts := httptest.NewServer(handler)
	c := NewClient(ts.URL, "vbr_test_key")
	return ts, c
}

func TestHealthCheck(t *testing.T) {
	ts, c := newTestServer(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/health" {
			t.Errorf("unexpected path: %s", r.URL.Path)
		}
		if r.Header.Get("Authorization") != "Bearer vbr_test_key" {
			t.Errorf("missing auth header")
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(HealthCheckResponse{Status: "ok", Timestamp: "2024-01-01T00:00:00Z"})
	})
	defer ts.Close()

	resp, err := c.HealthCheck()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if resp.Status != "ok" {
		t.Errorf("expected ok, got %s", resp.Status)
	}
}

func TestCreateWorkflow(t *testing.T) {
	ts, c := newTestServer(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" || r.URL.Path != "/workflows" {
			t.Errorf("unexpected %s %s", r.Method, r.URL.Path)
		}
		var req CreateWorkflowRequest
		json.NewDecoder(r.Body).Decode(&req)
		if req.Name != "Test Workflow" {
			t.Errorf("expected name 'Test Workflow', got '%s'", req.Name)
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(WorkflowResource{
			ID: "wf-1", UserID: "user-1", Name: req.Name,
			Status: "draft", CreatedAt: "2024-01-01", UpdatedAt: "2024-01-01",
		})
	})
	defer ts.Close()

	desc := "A test"
	resp, err := c.CreateWorkflow(&CreateWorkflowRequest{
		Name:        "Test Workflow",
		Description: &desc,
		Definition:  json.RawMessage(`{"steps":[]}`),
		UserID:      "user-1",
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if resp.ID != "wf-1" {
		t.Errorf("expected wf-1, got %s", resp.ID)
	}
}

func TestListWorkflows(t *testing.T) {
	ts, c := newTestServer(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("userId") != "user-1" {
			t.Errorf("expected userId=user-1, got %s", r.URL.Query().Get("userId"))
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(ListWorkflowsResponse{Data: []WorkflowResource{}, Total: 0, Limit: 50, Offset: 0})
	})
	defer ts.Close()

	userID := "user-1"
	resp, err := c.ListWorkflows(&ListWorkflowsQuery{UserID: &userID})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if resp.Total != 0 {
		t.Errorf("expected 0 total, got %d", resp.Total)
	}
}

func TestGetWorkflow(t *testing.T) {
	ts, c := newTestServer(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/workflows/wf-1" {
			t.Errorf("unexpected path: %s", r.URL.Path)
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(WorkflowResource{ID: "wf-1", Name: "Test", Status: "active"})
	})
	defer ts.Close()

	resp, err := c.GetWorkflow("wf-1")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if resp.ID != "wf-1" {
		t.Errorf("expected wf-1, got %s", resp.ID)
	}
}

func TestUpdateWorkflow(t *testing.T) {
	ts, c := newTestServer(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "PATCH" {
			t.Errorf("expected PATCH, got %s", r.Method)
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(WorkflowResource{ID: "wf-1", Status: "active"})
	})
	defer ts.Close()

	status := "active"
	resp, err := c.UpdateWorkflow("wf-1", &UpdateWorkflowRequest{Status: &status})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if resp.Status != "active" {
		t.Errorf("expected active, got %s", resp.Status)
	}
}

func TestDeleteWorkflow(t *testing.T) {
	ts, c := newTestServer(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "DELETE" {
			t.Errorf("expected DELETE, got %s", r.Method)
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(DeleteWorkflowResponse{Deleted: true, ID: "wf-1"})
	})
	defer ts.Close()

	resp, err := c.DeleteWorkflow("wf-1")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !resp.Deleted {
		t.Error("expected deleted=true")
	}
}

func TestExecuteWorkflow(t *testing.T) {
	ts, c := newTestServer(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/workflows/wf-1/execute" {
			t.Errorf("unexpected path: %s", r.URL.Path)
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(ExecutionResource{
			ID: "exec-1", WorkflowID: "wf-1", Status: "running", Input: `{"key":"val"}`,
			StartedAt: "2024-01-01", CreatedAt: "2024-01-01", UpdatedAt: "2024-01-01",
		})
	})
	defer ts.Close()

	resp, err := c.ExecuteWorkflow("wf-1", &ExecuteWorkflowRequest{
		TriggerData: json.RawMessage(`{"key":"val"}`),
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if resp.ID != "exec-1" {
		t.Errorf("expected exec-1, got %s", resp.ID)
	}
}

func TestGetExecution(t *testing.T) {
	ts, c := newTestServer(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(GetExecutionResponse{
			ID: "exec-1", WorkflowID: "wf-1", Status: "completed",
			Input: `{}`, StartedAt: "2024-01-01", CreatedAt: "2024-01-01", UpdatedAt: "2024-01-01",
			Events: []ExecutionEventResource{
				{ID: "ev-1", ExecutionID: "exec-1", Type: "step_started", Payload: `{}`, Timestamp: "2024-01-01"},
			},
		})
	})
	defer ts.Close()

	resp, err := c.GetExecution("exec-1")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(resp.Events) != 1 {
		t.Errorf("expected 1 event, got %d", len(resp.Events))
	}
}

func TestListExecutions(t *testing.T) {
	ts, c := newTestServer(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(ListExecutionsResponse{Data: []ExecutionResource{}, Total: 0, Limit: 50, Offset: 0})
	})
	defer ts.Close()

	resp, err := c.ListExecutions(nil)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if resp.Total != 0 {
		t.Errorf("expected 0, got %d", resp.Total)
	}
}

func TestErrorHandlingStructured(t *testing.T) {
	ts, c := newTestServer(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(404)
		w.Write([]byte(`{"error":{"code":"NOT_FOUND","message":"Workflow not found"}}`))
	})
	defer ts.Close()

	_, err := c.GetWorkflow("nonexistent")
	if err == nil {
		t.Fatal("expected error")
	}
	var apiErr *APIError
	if !errors.As(err, &apiErr) {
		t.Fatalf("expected APIError, got %T", err)
	}
	if apiErr.StatusCode != 404 {
		t.Errorf("expected 404, got %d", apiErr.StatusCode)
	}
	if apiErr.Code != "NOT_FOUND" {
		t.Errorf("expected NOT_FOUND, got %s", apiErr.Code)
	}
}

func TestErrorHandlingSimple(t *testing.T) {
	ts, c := newTestServer(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(404)
		w.Write([]byte(`{"error":"Workflow not found: wf-99"}`))
	})
	defer ts.Close()

	_, err := c.GetWorkflow("wf-99")
	if err == nil {
		t.Fatal("expected error")
	}
	var apiErr *APIError
	if !errors.As(err, &apiErr) {
		t.Fatalf("expected APIError, got %T", err)
	}
	if apiErr.Code != "UNKNOWN" {
		t.Errorf("expected UNKNOWN, got %s", apiErr.Code)
	}
	if apiErr.Message != "Workflow not found: wf-99" {
		t.Errorf("unexpected message: %s", apiErr.Message)
	}
}

func TestGrantPermission(t *testing.T) {
	ts, c := newTestServer(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/workflows/wf-1/permissions/grant" {
			t.Errorf("unexpected path: %s", r.URL.Path)
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"granted":true,"userId":"alice","workflowId":"wf-1","permission":"execute"}`))
	})
	defer ts.Close()

	result, err := c.GrantPermission("wf-1", &GrantPermissionRequest{
		UserID: "alice", Permission: "execute", GrantedBy: "user-1",
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result == nil {
		t.Fatal("expected result")
	}
}

func TestListPermissions(t *testing.T) {
	ts, c := newTestServer(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("userId") != "alice" {
			t.Errorf("expected userId=alice")
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(ListPermissionsResponse{Data: []json.RawMessage{}, WorkflowID: "wf-1"})
	})
	defer ts.Close()

	userID := "alice"
	resp, err := c.ListPermissions("wf-1", &userID)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if resp.WorkflowID != "wf-1" {
		t.Errorf("expected wf-1, got %s", resp.WorkflowID)
	}
}

func TestRevokePermission(t *testing.T) {
	ts, c := newTestServer(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(RevokePermissionResponse{
			Revoked: true, UserID: "alice", WorkflowID: "wf-1", Permission: "execute",
		})
	})
	defer ts.Close()

	resp, err := c.RevokePermission("wf-1", &RevokePermissionRequest{UserID: "alice", Permission: "execute"})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !resp.Revoked {
		t.Error("expected revoked=true")
	}
}

func TestListIntegrations(t *testing.T) {
	ts, c := newTestServer(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(ListIntegrationsResponse{
			Data: []IntegrationInfo{
				{Name: "slack", DisplayName: "Slack", AuthType: "oauth2", Scopes: []string{"chat:write"}, Connected: false},
			},
		})
	})
	defer ts.Close()

	resp, err := c.ListIntegrations()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(resp.Data) != 1 {
		t.Errorf("expected 1 integration, got %d", len(resp.Data))
	}
	if resp.Data[0].Name != "slack" {
		t.Errorf("expected slack, got %s", resp.Data[0].Name)
	}
}

func TestListWorkflowExecutions(t *testing.T) {
	ts, c := newTestServer(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/workflows/wf-1/executions" {
			t.Errorf("unexpected path: %s", r.URL.Path)
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(ListWorkflowExecutionsResponse{
			Data: []ExecutionResource{}, Total: 0, Limit: 50, Offset: 0, WorkflowID: "wf-1",
		})
	})
	defer ts.Close()

	resp, err := c.ListWorkflowExecutions("wf-1", nil, nil)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if resp.WorkflowID != "wf-1" {
		t.Errorf("expected wf-1, got %s", resp.WorkflowID)
	}
}

func TestAPIErrorDisplay(t *testing.T) {
	err := &APIError{StatusCode: 404, Code: "NOT_FOUND", Message: "Workflow not found"}
	expected := "[404] NOT_FOUND: Workflow not found"
	if err.Error() != expected {
		t.Errorf("expected %q, got %q", expected, err.Error())
	}
}

func TestConnectionError(t *testing.T) {
	c := NewClient("http://localhost:99999", "")
	_, err := c.HealthCheck()
	if err == nil {
		t.Fatal("expected error for bad port")
	}
	var connErr *ConnectionError
	if !errors.As(err, &connErr) {
		t.Fatalf("expected ConnectionError, got %T: %v", err, err)
	}
}
