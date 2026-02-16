//! Async HTTP client for the Vertebra API.
//!
//! [`VertebraClient`] wraps `reqwest::Client` and provides typed async methods
//! for all 22 Vertebra protocol endpoints across the three routers:
//!
//! - **VertebraRouter** (8): workflow CRUD, execution CRUD
//! - **WorkflowAPIRouter** (7): generate, refine, accept, permissions, workflow executions
//! - **IntegrationHubRouter** (7): integrations, OAuth, health

use reqwest::Client;
use serde_json::Value;

use crate::error::{ErrorResponseBody, SimpleErrorBody, VertebraError};
use crate::types::*;

/// Async client for the Vertebra HTTP API.
///
/// # Example
///
/// ```rust,ignore
/// use vertebra_rs::VertebraClient;
///
/// #[tokio::main]
/// async fn main() -> Result<(), vertebra_rs::VertebraError> {
///     let client = VertebraClient::new(
///         "http://localhost:3000",
///         Some("vbr_my_api_key".into()),
///     );
///
///     let workflows = client.list_workflows(None).await?;
///     println!("Found {} workflows", workflows.total);
///     Ok(())
/// }
/// ```
pub struct VertebraClient {
    http: Client,
    base_url: String,
    api_key: Option<String>,
}

impl VertebraClient {
    /// Create a new client.
    ///
    /// * `base_url` — The root URL of the Vertebra API (e.g. `http://localhost:3000`).
    ///   A trailing slash will be stripped.
    /// * `api_key` — Optional Bearer token (format: `vbr_<key>`).
    pub fn new(base_url: &str, api_key: Option<String>) -> Self {
        Self {
            http: Client::new(),
            base_url: base_url.trim_end_matches('/').to_string(),
            api_key,
        }
    }

    /// Returns the base URL (without trailing slash).
    pub fn base_url(&self) -> &str {
        &self.base_url
    }

    /// Returns the API key, if set.
    pub fn api_key(&self) -> Option<&str> {
        self.api_key.as_deref()
    }

    /// Returns a reference to the underlying `reqwest::Client`.
    pub fn http_client(&self) -> &Client {
        &self.http
    }

    // -----------------------------------------------------------------------
    // Internal helpers
    // -----------------------------------------------------------------------

    fn url(&self, path: &str) -> String {
        format!("{}{}", self.base_url, path)
    }

    fn auth(&self, builder: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
        match &self.api_key {
            Some(key) => builder.header("Authorization", format!("Bearer {key}")),
            None => builder,
        }
    }

    async fn handle_response<T: serde::de::DeserializeOwned>(
        &self,
        response: reqwest::Response,
    ) -> Result<T, VertebraError> {
        let status = response.status().as_u16();
        if response.status().is_success() {
            Ok(response.json::<T>().await?)
        } else {
            let body_text = response.text().await.unwrap_or_default();
            // Try structured error format: {"error": {"code": ..., "message": ...}}
            if let Ok(err_body) = serde_json::from_str::<ErrorResponseBody>(&body_text) {
                return Err(VertebraError::from_api_response(status, err_body));
            }
            // Try simple error format: {"error": "message string"}
            if let Ok(err_body) = serde_json::from_str::<SimpleErrorBody>(&body_text) {
                return Err(VertebraError::from_simple_error(status, err_body));
            }
            Err(VertebraError::UnexpectedResponse {
                status_code: status,
                body: body_text,
            })
        }
    }

    // =======================================================================
    // VertebraRouter — 8 endpoints
    // =======================================================================

    /// `POST /workflows` — Create a new workflow.
    pub async fn create_workflow(
        &self,
        req: &CreateWorkflowRequest,
    ) -> Result<WorkflowResource, VertebraError> {
        let resp = self.auth(self.http.post(self.url("/workflows")).json(req)).send().await?;
        self.handle_response(resp).await
    }

    /// `GET /workflows` — List workflows with optional filtering and pagination.
    pub async fn list_workflows(
        &self,
        query: Option<&ListWorkflowsQuery>,
    ) -> Result<ListWorkflowsResponse, VertebraError> {
        let mut builder = self.http.get(self.url("/workflows"));
        if let Some(q) = query {
            builder = builder.query(q);
        }
        let resp = self.auth(builder).send().await?;
        self.handle_response(resp).await
    }

    /// `GET /workflows/:id` — Get a single workflow by ID.
    pub async fn get_workflow(&self, id: &str) -> Result<WorkflowResource, VertebraError> {
        let resp = self
            .auth(self.http.get(self.url(&format!("/workflows/{id}"))))
            .send()
            .await?;
        self.handle_response(resp).await
    }

    /// `PATCH /workflows/:id` — Update a workflow.
    pub async fn update_workflow(
        &self,
        id: &str,
        req: &UpdateWorkflowRequest,
    ) -> Result<WorkflowResource, VertebraError> {
        let resp = self
            .auth(self.http.patch(self.url(&format!("/workflows/{id}"))).json(req))
            .send()
            .await?;
        self.handle_response(resp).await
    }

    /// `DELETE /workflows/:id` — Delete a workflow.
    pub async fn delete_workflow(
        &self,
        id: &str,
    ) -> Result<DeleteWorkflowResponse, VertebraError> {
        let resp = self
            .auth(self.http.delete(self.url(&format!("/workflows/{id}"))))
            .send()
            .await?;
        self.handle_response(resp).await
    }

    /// `POST /workflows/:id/execute` — Trigger execution of a workflow.
    pub async fn execute_workflow(
        &self,
        id: &str,
        req: &ExecuteWorkflowRequest,
    ) -> Result<ExecutionResource, VertebraError> {
        let resp = self
            .auth(
                self.http
                    .post(self.url(&format!("/workflows/{id}/execute")))
                    .json(req),
            )
            .send()
            .await?;
        self.handle_response(resp).await
    }

    /// `GET /executions` — List executions with optional filtering and pagination.
    pub async fn list_executions(
        &self,
        query: Option<&ListExecutionsQuery>,
    ) -> Result<ListExecutionsResponse, VertebraError> {
        let mut builder = self.http.get(self.url("/executions"));
        if let Some(q) = query {
            builder = builder.query(q);
        }
        let resp = self.auth(builder).send().await?;
        self.handle_response(resp).await
    }

    /// `GET /executions/:id` — Get a single execution with its events.
    pub async fn get_execution(
        &self,
        id: &str,
    ) -> Result<GetExecutionResponse, VertebraError> {
        let resp = self
            .auth(self.http.get(self.url(&format!("/executions/{id}"))))
            .send()
            .await?;
        self.handle_response(resp).await
    }

    // =======================================================================
    // WorkflowAPIRouter — 7 endpoints
    // =======================================================================

    /// `POST /workflows/generate` — Generate a workflow from natural language.
    pub async fn generate_workflow(
        &self,
        req: &GenerateWorkflowRequest,
    ) -> Result<GenerateWorkflowResponse, VertebraError> {
        let resp = self
            .auth(self.http.post(self.url("/workflows/generate")).json(req))
            .send()
            .await?;
        self.handle_response(resp).await
    }

    /// `POST /workflows/generate/refine` — Refine a generated workflow.
    pub async fn refine_workflow(
        &self,
        req: &RefineWorkflowRequest,
    ) -> Result<RefineWorkflowResponse, VertebraError> {
        let resp = self
            .auth(self.http.post(self.url("/workflows/generate/refine")).json(req))
            .send()
            .await?;
        self.handle_response(resp).await
    }

    /// `POST /workflows/generate/accept` — Accept description and generate WDL.
    pub async fn accept_description(
        &self,
        req: &AcceptDescriptionRequest,
    ) -> Result<AcceptDescriptionResponse, VertebraError> {
        let resp = self
            .auth(self.http.post(self.url("/workflows/generate/accept")).json(req))
            .send()
            .await?;
        self.handle_response(resp).await
    }

    /// `GET /workflows/:id/permissions` — List permissions for a workflow.
    pub async fn list_permissions(
        &self,
        workflow_id: &str,
        user_id: Option<&str>,
    ) -> Result<ListPermissionsResponse, VertebraError> {
        let mut builder = self
            .http
            .get(self.url(&format!("/workflows/{workflow_id}/permissions")));
        if let Some(uid) = user_id {
            builder = builder.query(&[("userId", uid)]);
        }
        let resp = self.auth(builder).send().await?;
        self.handle_response(resp).await
    }

    /// `POST /workflows/:id/permissions/grant` — Grant a permission.
    pub async fn grant_permission(
        &self,
        workflow_id: &str,
        req: &GrantPermissionRequest,
    ) -> Result<Value, VertebraError> {
        let resp = self
            .auth(
                self.http
                    .post(self.url(&format!("/workflows/{workflow_id}/permissions/grant")))
                    .json(req),
            )
            .send()
            .await?;
        self.handle_response(resp).await
    }

    /// `POST /workflows/:id/permissions/revoke` — Revoke a permission.
    pub async fn revoke_permission(
        &self,
        workflow_id: &str,
        req: &RevokePermissionRequest,
    ) -> Result<RevokePermissionResponse, VertebraError> {
        let resp = self
            .auth(
                self.http
                    .post(self.url(&format!("/workflows/{workflow_id}/permissions/revoke")))
                    .json(req),
            )
            .send()
            .await?;
        self.handle_response(resp).await
    }

    /// `GET /workflows/:id/executions` — List executions for a specific workflow.
    pub async fn list_workflow_executions(
        &self,
        workflow_id: &str,
        limit: Option<u64>,
        offset: Option<u64>,
    ) -> Result<ListWorkflowExecutionsResponse, VertebraError> {
        let mut builder = self
            .http
            .get(self.url(&format!("/workflows/{workflow_id}/executions")));
        let mut params = Vec::new();
        if let Some(l) = limit {
            params.push(("limit", l.to_string()));
        }
        if let Some(o) = offset {
            params.push(("offset", o.to_string()));
        }
        if !params.is_empty() {
            builder = builder.query(&params);
        }
        let resp = self.auth(builder).send().await?;
        self.handle_response(resp).await
    }

    // =======================================================================
    // IntegrationHubRouter — 7 endpoints
    // =======================================================================

    /// `GET /health` — Hub health check.
    pub async fn health_check(&self) -> Result<HealthCheckResponse, VertebraError> {
        let resp = self.auth(self.http.get(self.url("/health"))).send().await?;
        self.handle_response(resp).await
    }

    /// `GET /integrations` — List available integrations.
    pub async fn list_integrations(&self) -> Result<ListIntegrationsResponse, VertebraError> {
        let resp = self
            .auth(self.http.get(self.url("/integrations")))
            .send()
            .await?;
        self.handle_response(resp).await
    }

    /// `GET /integrations/:name` — Get integration details.
    pub async fn get_integration(
        &self,
        name: &str,
    ) -> Result<IntegrationInfo, VertebraError> {
        let resp = self
            .auth(self.http.get(self.url(&format!("/integrations/{name}"))))
            .send()
            .await?;
        self.handle_response(resp).await
    }

    /// `POST /integrations/:name/oauth/initiate` — Start OAuth flow.
    pub async fn oauth_initiate(
        &self,
        integration_name: &str,
        user_id: &str,
    ) -> Result<OAuthInitiateResponse, VertebraError> {
        let resp = self
            .auth(
                self.http
                    .post(self.url(&format!(
                        "/integrations/{integration_name}/oauth/initiate"
                    )))
                    .query(&[("userId", user_id)]),
            )
            .send()
            .await?;
        self.handle_response(resp).await
    }

    /// `GET /integrations/:name/oauth/callback` — Handle OAuth callback.
    ///
    /// Note: This endpoint does not require authentication.
    pub async fn oauth_callback(
        &self,
        integration_name: &str,
        code: Option<&str>,
        state: Option<&str>,
        error: Option<&str>,
    ) -> Result<OAuthCallbackResponse, VertebraError> {
        let mut params = Vec::new();
        if let Some(c) = code {
            params.push(("code", c));
        }
        if let Some(s) = state {
            params.push(("state", s));
        }
        if let Some(e) = error {
            params.push(("error", e));
        }
        // No auth required for OAuth callback
        let resp = self
            .http
            .get(self.url(&format!(
                "/integrations/{integration_name}/oauth/callback"
            )))
            .query(&params)
            .send()
            .await?;
        self.handle_response(resp).await
    }

    /// `POST /integrations/:name/oauth/refresh` — Refresh an OAuth token.
    pub async fn oauth_refresh(
        &self,
        integration_name: &str,
        user_id: &str,
    ) -> Result<OAuthRefreshResponse, VertebraError> {
        let resp = self
            .auth(
                self.http
                    .post(self.url(&format!(
                        "/integrations/{integration_name}/oauth/refresh"
                    )))
                    .query(&[("userId", user_id)]),
            )
            .send()
            .await?;
        self.handle_response(resp).await
    }

    /// `DELETE /integrations/:name/disconnect` — Disconnect an integration.
    pub async fn disconnect_integration(
        &self,
        integration_name: &str,
        user_id: &str,
    ) -> Result<DisconnectResponse, VertebraError> {
        let resp = self
            .auth(
                self.http
                    .delete(self.url(&format!(
                        "/integrations/{integration_name}/disconnect"
                    )))
                    .query(&[("userId", user_id)]),
            )
            .send()
            .await?;
        self.handle_response(resp).await
    }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn client_construction_no_key() {
        let client = VertebraClient::new("http://localhost:3000", None);
        assert_eq!(client.base_url(), "http://localhost:3000");
        assert!(client.api_key().is_none());
    }

    #[test]
    fn client_construction_with_key() {
        let client = VertebraClient::new(
            "http://localhost:3000/",
            Some("vbr_test_key".into()),
        );
        // Trailing slash should be stripped
        assert_eq!(client.base_url(), "http://localhost:3000");
        assert_eq!(client.api_key(), Some("vbr_test_key"));
    }

    #[test]
    fn url_construction() {
        let client = VertebraClient::new("http://localhost:3000", None);
        assert_eq!(client.url("/workflows"), "http://localhost:3000/workflows");
        assert_eq!(
            client.url("/workflows/wf-1/execute"),
            "http://localhost:3000/workflows/wf-1/execute"
        );
    }

    #[test]
    fn client_exposes_http_client() {
        let client = VertebraClient::new("http://localhost:3000", None);
        // Just verify we can get a reference without panicking.
        let _http = client.http_client();
    }
}
