"""
Async client for the Vertebra HTTP API.

Usage:
    from vertebra import VertebraClient

    async with VertebraClient("http://localhost:3000", api_key="vbr_...") as client:
        workflows = await client.list_workflows()
"""

from typing import Any, Dict, Optional

import aiohttp

from .errors import VertebraAPIError, VertebraConnectionError, VertebraError
from .types import (
    AcceptDescriptionResponse,
    DeleteWorkflowResponse,
    DisconnectResponse,
    ExecutionResource,
    GenerateWorkflowResponse,
    GetExecutionResponse,
    HealthCheckResponse,
    IntegrationInfo,
    ListExecutionsResponse,
    ListIntegrationsResponse,
    ListPermissionsResponse,
    ListWorkflowExecutionsResponse,
    ListWorkflowsResponse,
    OAuthCallbackResponse,
    OAuthInitiateResponse,
    OAuthRefreshResponse,
    RefineWorkflowResponse,
    RevokePermissionResponse,
    WorkflowResource,
)


class VertebraClient:
    """
    Async client for the Vertebra durable workflow engine API.

    Covers all 22 endpoints across VertebraRouter, WorkflowAPIRouter,
    and IntegrationHubRouter.
    """

    def __init__(
        self,
        base_url: str,
        api_key: Optional[str] = None,
        session: Optional[aiohttp.ClientSession] = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self._session = session
        self._owns_session = session is None

    async def _get_session(self) -> aiohttp.ClientSession:
        if self._session is None or self._session.closed:
            self._session = aiohttp.ClientSession()
            self._owns_session = True
        return self._session

    async def close(self) -> None:
        """Close the underlying HTTP session if we own it."""
        if self._owns_session and self._session and not self._session.closed:
            await self._session.close()

    async def __aenter__(self) -> "VertebraClient":
        return self

    async def __aexit__(self, *args: Any) -> None:
        await self.close()

    def _headers(self) -> Dict[str, str]:
        headers: Dict[str, str] = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        return headers

    async def _request(
        self,
        method: str,
        path: str,
        *,
        json: Optional[Dict[str, Any]] = None,
        params: Optional[Dict[str, Any]] = None,
    ) -> Any:
        """Make an HTTP request and return the parsed JSON response."""
        session = await self._get_session()
        url = f"{self.base_url}{path}"

        # Filter out None values from params
        if params:
            params = {k: v for k, v in params.items() if v is not None}

        try:
            async with session.request(
                method,
                url,
                json=json,
                params=params or None,
                headers=self._headers(),
            ) as resp:
                body = await resp.json()

                if resp.status >= 400:
                    error = body.get("error", {})
                    if isinstance(error, str):
                        # Server returns {"error": "message string"}
                        raise VertebraAPIError(
                            status_code=resp.status,
                            code="UNKNOWN",
                            message=error,
                        )
                    raise VertebraAPIError(
                        status_code=resp.status,
                        code=error.get("code", "UNKNOWN"),
                        message=error.get("message", "Unknown error"),
                        details=error.get("details"),
                    )

                return body
        except VertebraError:
            raise
        except aiohttp.ClientError as exc:
            raise VertebraConnectionError(str(exc)) from exc

    # -----------------------------------------------------------------------
    # VertebraRouter (8 endpoints)
    # -----------------------------------------------------------------------

    async def create_workflow(
        self,
        name: str,
        definition: Any,
        user_id: str,
        description: Optional[str] = None,
    ) -> WorkflowResource:
        """POST /workflows -- Create a new workflow."""
        payload: Dict[str, Any] = {
            "name": name,
            "definition": definition,
            "userId": user_id,
        }
        if description is not None:
            payload["description"] = description
        return await self._request("POST", "/workflows", json=payload)

    async def list_workflows(
        self,
        user_id: Optional[str] = None,
        limit: Optional[int] = None,
        offset: Optional[int] = None,
    ) -> ListWorkflowsResponse:
        """GET /workflows -- List workflows with pagination."""
        return await self._request(
            "GET",
            "/workflows",
            params={"userId": user_id, "limit": limit, "offset": offset},
        )

    async def get_workflow(self, workflow_id: str) -> WorkflowResource:
        """GET /workflows/:id -- Get a single workflow."""
        return await self._request("GET", f"/workflows/{workflow_id}")

    async def update_workflow(
        self,
        workflow_id: str,
        *,
        name: Optional[str] = None,
        description: Optional[str] = None,
        definition: Optional[Any] = None,
        status: Optional[str] = None,
    ) -> WorkflowResource:
        """PATCH /workflows/:id -- Update a workflow."""
        payload: Dict[str, Any] = {}
        if name is not None:
            payload["name"] = name
        if description is not None:
            payload["description"] = description
        if definition is not None:
            payload["definition"] = definition
        if status is not None:
            payload["status"] = status
        return await self._request(
            "PATCH", f"/workflows/{workflow_id}", json=payload
        )

    async def delete_workflow(self, workflow_id: str) -> DeleteWorkflowResponse:
        """DELETE /workflows/:id -- Delete a workflow."""
        return await self._request("DELETE", f"/workflows/{workflow_id}")

    async def execute_workflow(
        self,
        workflow_id: str,
        trigger_data: Optional[Dict[str, Any]] = None,
        user_id: Optional[str] = None,
    ) -> ExecutionResource:
        """POST /workflows/:id/execute -- Trigger execution of a workflow."""
        payload: Dict[str, Any] = {}
        if trigger_data is not None:
            payload["triggerData"] = trigger_data
        if user_id is not None:
            payload["userId"] = user_id
        return await self._request(
            "POST", f"/workflows/{workflow_id}/execute", json=payload
        )

    async def list_executions(
        self,
        workflow_id: Optional[str] = None,
        limit: Optional[int] = None,
        offset: Optional[int] = None,
    ) -> ListExecutionsResponse:
        """GET /executions -- List executions."""
        return await self._request(
            "GET",
            "/executions",
            params={
                "workflowId": workflow_id,
                "limit": limit,
                "offset": offset,
            },
        )

    async def get_execution(self, execution_id: str) -> GetExecutionResponse:
        """GET /executions/:id -- Get execution with events."""
        return await self._request("GET", f"/executions/{execution_id}")

    # -----------------------------------------------------------------------
    # WorkflowAPIRouter (7 endpoints)
    # -----------------------------------------------------------------------

    async def generate_workflow(
        self,
        description: str,
        session_id: Optional[str] = None,
    ) -> GenerateWorkflowResponse:
        """POST /workflows/generate -- Generate workflow from NL."""
        payload: Dict[str, Any] = {"description": description}
        if session_id is not None:
            payload["sessionId"] = session_id
        return await self._request("POST", "/workflows/generate", json=payload)

    async def refine_workflow(
        self,
        session_id: str,
        feedback: str,
    ) -> RefineWorkflowResponse:
        """POST /workflows/generate/refine -- Refine generated workflow."""
        return await self._request(
            "POST",
            "/workflows/generate/refine",
            json={"sessionId": session_id, "feedback": feedback},
        )

    async def accept_description(
        self,
        session_id: str,
    ) -> AcceptDescriptionResponse:
        """POST /workflows/generate/accept -- Accept and generate WDL."""
        return await self._request(
            "POST",
            "/workflows/generate/accept",
            json={"sessionId": session_id},
        )

    async def list_permissions(
        self,
        workflow_id: str,
        user_id: Optional[str] = None,
    ) -> ListPermissionsResponse:
        """GET /workflows/:id/permissions -- List permission grants."""
        return await self._request(
            "GET",
            f"/workflows/{workflow_id}/permissions",
            params={"userId": user_id},
        )

    async def grant_permission(
        self,
        workflow_id: str,
        user_id: str,
        permission: str,
        granted_by: str,
    ) -> Any:
        """POST /workflows/:id/permissions/grant -- Grant a permission."""
        return await self._request(
            "POST",
            f"/workflows/{workflow_id}/permissions/grant",
            json={
                "userId": user_id,
                "permission": permission,
                "grantedBy": granted_by,
            },
        )

    async def revoke_permission(
        self,
        workflow_id: str,
        user_id: str,
        permission: str,
    ) -> RevokePermissionResponse:
        """POST /workflows/:id/permissions/revoke -- Revoke a permission."""
        return await self._request(
            "POST",
            f"/workflows/{workflow_id}/permissions/revoke",
            json={"userId": user_id, "permission": permission},
        )

    async def list_workflow_executions(
        self,
        workflow_id: str,
        limit: Optional[int] = None,
        offset: Optional[int] = None,
    ) -> ListWorkflowExecutionsResponse:
        """GET /workflows/:id/executions -- List executions for a workflow."""
        return await self._request(
            "GET",
            f"/workflows/{workflow_id}/executions",
            params={"limit": limit, "offset": offset},
        )

    # -----------------------------------------------------------------------
    # IntegrationHubRouter (7 endpoints)
    # -----------------------------------------------------------------------

    async def health(self) -> HealthCheckResponse:
        """GET /health -- Hub health check."""
        return await self._request("GET", "/health")

    async def list_integrations(self) -> ListIntegrationsResponse:
        """GET /integrations -- List available integrations."""
        return await self._request("GET", "/integrations")

    async def get_integration(self, name: str) -> IntegrationInfo:
        """GET /integrations/:name -- Get integration details."""
        return await self._request("GET", f"/integrations/{name}")

    async def initiate_oauth(
        self,
        name: str,
        user_id: str,
    ) -> OAuthInitiateResponse:
        """POST /integrations/:name/oauth/initiate -- Start OAuth flow."""
        return await self._request(
            "POST",
            f"/integrations/{name}/oauth/initiate",
            params={"userId": user_id},
        )

    async def oauth_callback(
        self,
        name: str,
        code: Optional[str] = None,
        state: Optional[str] = None,
        error: Optional[str] = None,
    ) -> OAuthCallbackResponse:
        """GET /integrations/:name/oauth/callback -- OAuth callback."""
        return await self._request(
            "GET",
            f"/integrations/{name}/oauth/callback",
            params={"code": code, "state": state, "error": error},
        )

    async def refresh_oauth(
        self,
        name: str,
        user_id: str,
    ) -> OAuthRefreshResponse:
        """POST /integrations/:name/oauth/refresh -- Refresh OAuth token."""
        return await self._request(
            "POST",
            f"/integrations/{name}/oauth/refresh",
            params={"userId": user_id},
        )

    async def disconnect_integration(
        self,
        name: str,
        user_id: str,
    ) -> DisconnectResponse:
        """DELETE /integrations/:name/disconnect -- Disconnect integration."""
        return await self._request(
            "DELETE",
            f"/integrations/{name}/disconnect",
            params={"userId": user_id},
        )
