//! Protocol types for the Vertebra HTTP API.
//!
//! These structs mirror the wire format defined in the TypeScript protocol
//! specification (`packages/core/src/protocol/types.ts`). All types derive
//! `Serialize` and `Deserialize` for JSON round-tripping via `serde`.

use serde::{Deserialize, Serialize};

// ---------------------------------------------------------------------------
// Common
// ---------------------------------------------------------------------------

/// Standard paginated list response wrapper.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PaginatedResponse<T> {
    pub data: Vec<T>,
    pub total: u64,
    pub limit: u64,
    pub offset: u64,
}

/// Pagination query parameters.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PaginationParams {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub limit: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub offset: Option<u64>,
}

// ---------------------------------------------------------------------------
// Workflow status enum
// ---------------------------------------------------------------------------

/// Valid workflow status values.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WorkflowStatus {
    Draft,
    Active,
    Paused,
    Archived,
}

// ---------------------------------------------------------------------------
// Workflow resource
// ---------------------------------------------------------------------------

/// A workflow resource as returned by the API.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowResource {
    pub id: String,
    pub user_id: String,
    pub name: String,
    pub description: String,
    pub definition: String,
    pub status: WorkflowStatus,
    pub created_at: String,
    pub updated_at: String,
}

// ---------------------------------------------------------------------------
// Execution resource
// ---------------------------------------------------------------------------

/// An execution resource as returned by the API.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecutionResource {
    pub id: String,
    pub workflow_id: String,
    pub status: String,
    /// JSON-serialized input (trigger data).
    pub input: String,
    /// JSON-serialized output, null while running.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub started_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub completed_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// An execution event resource.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecutionEventResource {
    pub id: String,
    pub execution_id: String,
    #[serde(rename = "type")]
    pub event_type: String,
    /// JSON-serialized event payload.
    pub payload: String,
    pub timestamp: String,
}

// ---------------------------------------------------------------------------
// VertebraRouter request/response types (8 endpoints)
// ---------------------------------------------------------------------------

/// POST /workflows — Create workflow request body.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateWorkflowRequest {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub definition: serde_json::Value,
    pub user_id: String,
}

/// GET /workflows — Query parameters.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListWorkflowsQuery {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub user_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub limit: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub offset: Option<u64>,
}

/// Response for GET /workflows.
pub type ListWorkflowsResponse = PaginatedResponse<WorkflowResource>;

/// PATCH /workflows/:id — Update workflow request body.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateWorkflowRequest {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub definition: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<WorkflowStatus>,
}

/// DELETE /workflows/:id — Response.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeleteWorkflowResponse {
    pub deleted: bool,
    pub id: String,
}

/// POST /workflows/:id/execute — Request body.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecuteWorkflowRequest {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trigger_data: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub user_id: Option<String>,
}

/// GET /executions — Query parameters.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListExecutionsQuery {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub workflow_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub limit: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub offset: Option<u64>,
}

/// Response for GET /executions.
pub type ListExecutionsResponse = PaginatedResponse<ExecutionResource>;

/// GET /executions/:id — Response with events.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetExecutionResponse {
    pub id: String,
    pub workflow_id: String,
    pub status: String,
    /// JSON-serialized input (trigger data).
    pub input: String,
    /// JSON-serialized output, null while running.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub started_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub completed_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub events: Vec<ExecutionEventResource>,
}

// ---------------------------------------------------------------------------
// WorkflowAPIRouter request/response types (7 endpoints)
// ---------------------------------------------------------------------------

/// POST /workflows/generate — Request body.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateWorkflowRequest {
    pub description: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
}

/// POST /workflows/generate — Response.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateWorkflowResponse {
    pub session_id: String,
    pub description: serde_json::Value,
    pub state: serde_json::Value,
}

/// POST /workflows/generate/refine — Request body.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RefineWorkflowRequest {
    pub session_id: String,
    pub feedback: String,
}

/// POST /workflows/generate/refine — Response.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RefineWorkflowResponse {
    pub session_id: String,
    pub description: serde_json::Value,
    pub state: serde_json::Value,
}

/// POST /workflows/generate/accept — Request body.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AcceptDescriptionRequest {
    pub session_id: String,
}

/// Validation result within an accept response.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AcceptValidation {
    pub valid: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stage: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub errors: Option<Vec<serde_json::Value>>,
}

/// POST /workflows/generate/accept — Response.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AcceptDescriptionResponse {
    pub session_id: String,
    pub wdl: serde_json::Value,
    pub description: serde_json::Value,
    pub state: serde_json::Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub validation: Option<AcceptValidation>,
}

/// GET /workflows/:id/permissions — Response.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListPermissionsResponse {
    pub data: Vec<serde_json::Value>,
    pub workflow_id: String,
}

/// POST /workflows/:id/permissions/grant — Request body.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GrantPermissionRequest {
    pub user_id: String,
    pub permission: String,
    pub granted_by: String,
}

/// POST /workflows/:id/permissions/revoke — Request body.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RevokePermissionRequest {
    pub user_id: String,
    pub permission: String,
}

/// POST /workflows/:id/permissions/revoke — Response.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RevokePermissionResponse {
    pub revoked: bool,
    pub user_id: String,
    pub workflow_id: String,
    pub permission: String,
}

/// GET /workflows/:id/executions — Response.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListWorkflowExecutionsResponse {
    pub data: Vec<ExecutionResource>,
    pub total: u64,
    pub limit: u64,
    pub offset: u64,
    pub workflow_id: String,
}

// ---------------------------------------------------------------------------
// IntegrationHubRouter request/response types (7 endpoints)
// ---------------------------------------------------------------------------

/// Integration info as returned by the hub API.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IntegrationInfo {
    pub name: String,
    pub display_name: String,
    pub description: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    pub auth_type: String,
    pub scopes: Vec<String>,
    pub connected: bool,
}

/// GET /health — Response.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HealthCheckResponse {
    pub status: String,
    pub timestamp: String,
}

/// GET /integrations — Response.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ListIntegrationsResponse {
    pub data: Vec<IntegrationInfo>,
}

/// POST /integrations/:name/oauth/initiate — Response.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuthInitiateResponse {
    pub authorization_url: String,
    pub state: String,
}

/// GET /integrations/:name/oauth/callback — Response.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuthCallbackResponse {
    pub success: bool,
    pub integration_name: String,
    pub user_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// POST /integrations/:name/oauth/refresh — Response.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuthRefreshResponse {
    pub success: bool,
    pub integration_name: String,
    pub user_id: String,
}

/// DELETE /integrations/:name/disconnect — Response.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DisconnectResponse {
    pub success: bool,
    pub integration_name: String,
    pub user_id: String,
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn workflow_status_serialization() {
        assert_eq!(
            serde_json::to_string(&WorkflowStatus::Draft).unwrap(),
            r#""draft""#
        );
        assert_eq!(
            serde_json::to_string(&WorkflowStatus::Active).unwrap(),
            r#""active""#
        );
        assert_eq!(
            serde_json::to_string(&WorkflowStatus::Paused).unwrap(),
            r#""paused""#
        );
        assert_eq!(
            serde_json::to_string(&WorkflowStatus::Archived).unwrap(),
            r#""archived""#
        );
    }

    #[test]
    fn workflow_status_deserialization() {
        let status: WorkflowStatus = serde_json::from_str(r#""active""#).unwrap();
        assert_eq!(status, WorkflowStatus::Active);
    }

    #[test]
    fn workflow_resource_roundtrip() {
        let json = r#"{
            "id": "wf-1",
            "userId": "user-1",
            "name": "My Workflow",
            "description": "A test workflow",
            "definition": "{}",
            "status": "draft",
            "createdAt": "2024-01-01T00:00:00Z",
            "updatedAt": "2024-01-01T00:00:00Z"
        }"#;
        let wf: WorkflowResource = serde_json::from_str(json).unwrap();
        assert_eq!(wf.id, "wf-1");
        assert_eq!(wf.user_id, "user-1");
        assert_eq!(wf.status, WorkflowStatus::Draft);

        let serialized = serde_json::to_value(&wf).unwrap();
        assert_eq!(serialized["userId"], "user-1");
        assert_eq!(serialized["createdAt"], "2024-01-01T00:00:00Z");
    }

    #[test]
    fn execution_resource_roundtrip() {
        let json = r#"{
            "id": "exec-1",
            "workflowId": "wf-1",
            "status": "completed",
            "input": "{\"key\":\"value\"}",
            "output": "{\"result\":42}",
            "startedAt": "2024-01-01T00:00:00Z",
            "completedAt": "2024-01-01T00:01:00Z",
            "createdAt": "2024-01-01T00:00:00Z",
            "updatedAt": "2024-01-01T00:01:00Z"
        }"#;
        let exec: ExecutionResource = serde_json::from_str(json).unwrap();
        assert_eq!(exec.id, "exec-1");
        assert_eq!(exec.workflow_id, "wf-1");
        assert!(exec.output.is_some());
        assert!(exec.completed_at.is_some());
        assert!(exec.error.is_none());
    }

    #[test]
    fn paginated_response_deserialization() {
        let json = r#"{
            "data": [],
            "total": 0,
            "limit": 50,
            "offset": 0
        }"#;
        let resp: PaginatedResponse<WorkflowResource> = serde_json::from_str(json).unwrap();
        assert_eq!(resp.total, 0);
        assert_eq!(resp.limit, 50);
        assert!(resp.data.is_empty());
    }

    #[test]
    fn integration_info_roundtrip() {
        let json = r#"{
            "name": "slack",
            "displayName": "Slack",
            "description": "Slack integration",
            "authType": "oauth2",
            "scopes": ["chat:write"],
            "connected": false
        }"#;
        let info: IntegrationInfo = serde_json::from_str(json).unwrap();
        assert_eq!(info.name, "slack");
        assert_eq!(info.display_name, "Slack");
        assert!(!info.connected);
        assert!(info.icon.is_none());

        let serialized = serde_json::to_value(&info).unwrap();
        assert_eq!(serialized["displayName"], "Slack");
        assert_eq!(serialized["authType"], "oauth2");
    }

    #[test]
    fn health_check_response_roundtrip() {
        let json = r#"{"status":"ok","timestamp":"2024-01-01T00:00:00Z"}"#;
        let resp: HealthCheckResponse = serde_json::from_str(json).unwrap();
        assert_eq!(resp.status, "ok");
    }

    #[test]
    fn create_workflow_request_serialization() {
        let req = CreateWorkflowRequest {
            name: "Test".into(),
            description: Some("A test".into()),
            definition: serde_json::json!({"steps": []}),
            user_id: "user-1".into(),
        };
        let val = serde_json::to_value(&req).unwrap();
        assert_eq!(val["name"], "Test");
        assert_eq!(val["userId"], "user-1");
        assert_eq!(val["definition"]["steps"], serde_json::json!([]));
    }

    #[test]
    fn update_workflow_request_skips_none() {
        let req = UpdateWorkflowRequest {
            status: Some(WorkflowStatus::Active),
            ..Default::default()
        };
        let val = serde_json::to_value(&req).unwrap();
        assert_eq!(val["status"], "active");
        assert!(val.get("name").is_none());
        assert!(val.get("description").is_none());
        assert!(val.get("definition").is_none());
    }

    #[test]
    fn oauth_initiate_response_roundtrip() {
        let json = r#"{"authorizationUrl":"https://example.com/oauth","state":"abc123"}"#;
        let resp: OAuthInitiateResponse = serde_json::from_str(json).unwrap();
        assert_eq!(resp.authorization_url, "https://example.com/oauth");
        assert_eq!(resp.state, "abc123");
    }

    #[test]
    fn revoke_permission_response_roundtrip() {
        let json = r#"{
            "revoked": true,
            "userId": "user-1",
            "workflowId": "wf-1",
            "permission": "execute"
        }"#;
        let resp: RevokePermissionResponse = serde_json::from_str(json).unwrap();
        assert!(resp.revoked);
        assert_eq!(resp.user_id, "user-1");
        assert_eq!(resp.workflow_id, "wf-1");
    }

    #[test]
    fn accept_description_response_with_validation() {
        let json = r#"{
            "sessionId": "sess-1",
            "wdl": {},
            "description": {},
            "state": {},
            "validation": {
                "valid": true,
                "stage": "final"
            }
        }"#;
        let resp: AcceptDescriptionResponse = serde_json::from_str(json).unwrap();
        assert_eq!(resp.session_id, "sess-1");
        let v = resp.validation.unwrap();
        assert!(v.valid);
        assert_eq!(v.stage.unwrap(), "final");
    }
}
