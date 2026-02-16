//! Integration-style tests for the vertebra-rs SDK.
//!
//! These tests exercise type serialization/deserialization, client construction,
//! error handling, and macro expansion without requiring a live server.

use vertebra_rs::*;

// ---------------------------------------------------------------------------
// Client construction
// ---------------------------------------------------------------------------

#[test]
fn client_new_without_api_key() {
    let client = VertebraClient::new("http://localhost:3000", None);
    assert_eq!(client.base_url(), "http://localhost:3000");
    assert!(client.api_key().is_none());
}

#[test]
fn client_new_with_api_key() {
    let client = VertebraClient::new(
        "https://api.vertebra.dev",
        Some("vbr_abc123".into()),
    );
    assert_eq!(client.base_url(), "https://api.vertebra.dev");
    assert_eq!(client.api_key(), Some("vbr_abc123"));
}

#[test]
fn client_strips_trailing_slash() {
    let client = VertebraClient::new("http://localhost:3000/", None);
    assert_eq!(client.base_url(), "http://localhost:3000");
}

// ---------------------------------------------------------------------------
// Type serialization / deserialization
// ---------------------------------------------------------------------------

#[test]
fn workflow_resource_from_json() {
    let json = serde_json::json!({
        "id": "wf-abc",
        "userId": "user-1",
        "name": "Email Notifier",
        "description": "Sends email on event",
        "definition": "{\"steps\":[]}",
        "status": "active",
        "createdAt": "2024-06-01T12:00:00Z",
        "updatedAt": "2024-06-01T12:30:00Z"
    });

    let wf: WorkflowResource = serde_json::from_value(json).unwrap();
    assert_eq!(wf.id, "wf-abc");
    assert_eq!(wf.name, "Email Notifier");
    assert_eq!(wf.status, WorkflowStatus::Active);
}

#[test]
fn workflow_resource_to_json_uses_camel_case() {
    let wf = WorkflowResource {
        id: "wf-1".into(),
        user_id: "user-1".into(),
        name: "Test".into(),
        description: "".into(),
        definition: "{}".into(),
        status: WorkflowStatus::Draft,
        created_at: "2024-01-01T00:00:00Z".into(),
        updated_at: "2024-01-01T00:00:00Z".into(),
    };

    let val = serde_json::to_value(&wf).unwrap();
    // Should use camelCase keys for wire format
    assert!(val.get("userId").is_some());
    assert!(val.get("createdAt").is_some());
    assert!(val.get("updatedAt").is_some());
    // Should NOT have snake_case keys
    assert!(val.get("user_id").is_none());
    assert!(val.get("created_at").is_none());
}

#[test]
fn execution_resource_optional_fields() {
    let json = serde_json::json!({
        "id": "exec-1",
        "workflowId": "wf-1",
        "status": "running",
        "input": "{}",
        "startedAt": "2024-01-01T00:00:00Z",
        "createdAt": "2024-01-01T00:00:00Z",
        "updatedAt": "2024-01-01T00:00:00Z"
    });

    let exec: ExecutionResource = serde_json::from_value(json).unwrap();
    assert!(exec.output.is_none());
    assert!(exec.error.is_none());
    assert!(exec.completed_at.is_none());
}

#[test]
fn paginated_response_with_workflows() {
    let json = serde_json::json!({
        "data": [
            {
                "id": "wf-1",
                "userId": "user-1",
                "name": "W1",
                "description": "",
                "definition": "{}",
                "status": "draft",
                "createdAt": "2024-01-01T00:00:00Z",
                "updatedAt": "2024-01-01T00:00:00Z"
            }
        ],
        "total": 1,
        "limit": 50,
        "offset": 0
    });

    let resp: PaginatedResponse<WorkflowResource> = serde_json::from_value(json).unwrap();
    assert_eq!(resp.data.len(), 1);
    assert_eq!(resp.total, 1);
    assert_eq!(resp.data[0].id, "wf-1");
}

#[test]
fn create_workflow_request_serialization() {
    let req = CreateWorkflowRequest {
        name: "New WF".into(),
        description: None,
        definition: serde_json::json!({"steps": []}),
        user_id: "user-1".into(),
    };

    let val = serde_json::to_value(&req).unwrap();
    assert_eq!(val["name"], "New WF");
    assert_eq!(val["userId"], "user-1");
    // description should be absent when None
    assert!(val.get("description").is_none());
}

#[test]
fn update_workflow_request_only_includes_set_fields() {
    let req = UpdateWorkflowRequest {
        status: Some(WorkflowStatus::Paused),
        ..Default::default()
    };

    let val = serde_json::to_value(&req).unwrap();
    assert_eq!(val["status"], "paused");
    assert!(val.get("name").is_none());
    assert!(val.get("definition").is_none());
}

#[test]
fn delete_workflow_response_deserialization() {
    let json = serde_json::json!({"deleted": true, "id": "wf-1"});
    let resp: DeleteWorkflowResponse = serde_json::from_value(json).unwrap();
    assert!(resp.deleted);
    assert_eq!(resp.id, "wf-1");
}

#[test]
fn integration_info_with_optional_icon() {
    let json = serde_json::json!({
        "name": "github",
        "displayName": "GitHub",
        "description": "GitHub integration",
        "icon": "https://example.com/github.png",
        "authType": "oauth2",
        "scopes": ["repo", "read:user"],
        "connected": true
    });

    let info: IntegrationInfo = serde_json::from_value(json).unwrap();
    assert_eq!(info.icon, Some("https://example.com/github.png".into()));
    assert!(info.connected);
    assert_eq!(info.scopes.len(), 2);
}

#[test]
fn generate_workflow_request_serialization() {
    let req = GenerateWorkflowRequest {
        description: "Send an email when a user signs up".into(),
        session_id: None,
    };

    let val = serde_json::to_value(&req).unwrap();
    assert_eq!(val["description"], "Send an email when a user signs up");
    assert!(val.get("sessionId").is_none());
}

#[test]
fn refine_workflow_request_serialization() {
    let req = RefineWorkflowRequest {
        session_id: "sess-1".into(),
        feedback: "Add error handling".into(),
    };

    let val = serde_json::to_value(&req).unwrap();
    assert_eq!(val["sessionId"], "sess-1");
    assert_eq!(val["feedback"], "Add error handling");
}

#[test]
fn accept_description_response_with_validation() {
    let json = serde_json::json!({
        "sessionId": "sess-1",
        "wdl": {"workflow": {}},
        "description": {"text": "A workflow"},
        "state": "accepted",
        "validation": {
            "valid": false,
            "stage": "syntax",
            "errors": [{"message": "invalid step"}]
        }
    });

    let resp: AcceptDescriptionResponse = serde_json::from_value(json).unwrap();
    assert_eq!(resp.session_id, "sess-1");
    let v = resp.validation.unwrap();
    assert!(!v.valid);
    assert_eq!(v.stage, Some("syntax".into()));
    assert_eq!(v.errors.unwrap().len(), 1);
}

#[test]
fn grant_permission_request_serialization() {
    let req = GrantPermissionRequest {
        user_id: "user-2".into(),
        permission: "execute".into(),
        granted_by: "user-1".into(),
    };

    let val = serde_json::to_value(&req).unwrap();
    assert_eq!(val["userId"], "user-2");
    assert_eq!(val["permission"], "execute");
    assert_eq!(val["grantedBy"], "user-1");
}

#[test]
fn revoke_permission_response_deserialization() {
    let json = serde_json::json!({
        "revoked": true,
        "userId": "user-2",
        "workflowId": "wf-1",
        "permission": "execute"
    });

    let resp: RevokePermissionResponse = serde_json::from_value(json).unwrap();
    assert!(resp.revoked);
    assert_eq!(resp.user_id, "user-2");
}

#[test]
fn oauth_initiate_response_deserialization() {
    let json = serde_json::json!({
        "authorizationUrl": "https://provider.com/oauth/authorize?client_id=abc",
        "state": "random-state-xyz"
    });

    let resp: OAuthInitiateResponse = serde_json::from_value(json).unwrap();
    assert!(resp.authorization_url.starts_with("https://"));
    assert_eq!(resp.state, "random-state-xyz");
}

#[test]
fn oauth_callback_response_with_error() {
    let json = serde_json::json!({
        "success": false,
        "integrationName": "slack",
        "userId": "user-1",
        "error": "access_denied"
    });

    let resp: OAuthCallbackResponse = serde_json::from_value(json).unwrap();
    assert!(!resp.success);
    assert_eq!(resp.error, Some("access_denied".into()));
}

#[test]
fn health_check_response_deserialization() {
    let json = serde_json::json!({
        "status": "ok",
        "timestamp": "2024-06-01T12:00:00Z"
    });

    let resp: HealthCheckResponse = serde_json::from_value(json).unwrap();
    assert_eq!(resp.status, "ok");
}

#[test]
fn disconnect_response_deserialization() {
    let json = serde_json::json!({
        "success": true,
        "integrationName": "slack",
        "userId": "user-1"
    });

    let resp: DisconnectResponse = serde_json::from_value(json).unwrap();
    assert!(resp.success);
    assert_eq!(resp.integration_name, "slack");
}

#[test]
fn list_workflow_executions_response() {
    let json = serde_json::json!({
        "data": [],
        "total": 0,
        "limit": 50,
        "offset": 0,
        "workflowId": "wf-1"
    });

    let resp: ListWorkflowExecutionsResponse = serde_json::from_value(json).unwrap();
    assert_eq!(resp.workflow_id, "wf-1");
    assert!(resp.data.is_empty());
}

// ---------------------------------------------------------------------------
// Error types
// ---------------------------------------------------------------------------

#[test]
fn vertebra_error_api_display() {
    let err = VertebraError::Api {
        status_code: 404,
        code: "NOT_FOUND".into(),
        message: "Workflow not found: wf-123".into(),
        details: None,
    };
    let msg = err.to_string();
    assert!(msg.contains("404"));
    assert!(msg.contains("NOT_FOUND"));
    assert!(msg.contains("Workflow not found: wf-123"));
}

#[test]
fn vertebra_error_unexpected_response_display() {
    let err = VertebraError::UnexpectedResponse {
        status_code: 502,
        body: "Bad Gateway".into(),
    };
    let msg = err.to_string();
    assert!(msg.contains("502"));
    assert!(msg.contains("Bad Gateway"));
}

#[test]
fn error_response_body_deserialization() {
    let json = r#"{"error":{"code":"VALIDATION_ERROR","message":"name is required","details":{"field":"name"}}}"#;
    let body: vertebra_rs::error::ErrorResponseBody = serde_json::from_str(json).unwrap();
    assert_eq!(body.error.code, "VALIDATION_ERROR");
    assert!(body.error.details.is_some());
}

// ---------------------------------------------------------------------------
// Macro: define_trigger!
// ---------------------------------------------------------------------------

mod trigger_macro_test {
    use vertebra_rs::define_trigger;

    define_trigger! {
        "webhook" => serde_json::Value,
        "schedule" => String,
        "manual" => (),
    }

    #[test]
    fn trigger_definitions_generated() {
        let triggers = registered_triggers();
        assert_eq!(triggers.len(), 3);
        assert_eq!(triggers[0].name, "webhook");
        assert_eq!(triggers[1].name, "schedule");
        assert_eq!(triggers[2].name, "manual");
    }
}

// ---------------------------------------------------------------------------
// Workflow status enum coverage
// ---------------------------------------------------------------------------

#[test]
fn all_workflow_statuses_deserialize() {
    for (json_str, expected) in [
        (r#""draft""#, WorkflowStatus::Draft),
        (r#""active""#, WorkflowStatus::Active),
        (r#""paused""#, WorkflowStatus::Paused),
        (r#""archived""#, WorkflowStatus::Archived),
    ] {
        let status: WorkflowStatus = serde_json::from_str(json_str).unwrap();
        assert_eq!(status, expected);
    }
}

#[test]
fn invalid_workflow_status_errors() {
    let result = serde_json::from_str::<WorkflowStatus>(r#""invalid""#);
    assert!(result.is_err());
}
