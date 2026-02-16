"""
Tests for the Vertebra Python SDK.

Uses unittest.mock to mock aiohttp responses without a real server.
"""

import asyncio
import json
from typing import Any, Dict, Optional
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from vertebra import (
    VertebraAPIError,
    VertebraClient,
    VertebraConnectionError,
    VertebraError,
    WorkflowResource,
    clear_registrations,
    define_api,
    define_trigger,
    get_registered_apis,
    get_registered_triggers,
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _make_mock_response(
    status: int = 200,
    body: Optional[Dict[str, Any]] = None,
) -> MagicMock:
    """Create a mock aiohttp response context manager."""
    resp = AsyncMock()
    resp.status = status
    resp.json = AsyncMock(return_value=body or {})

    # Make it work as an async context manager
    cm = MagicMock()
    cm.__aenter__ = AsyncMock(return_value=resp)
    cm.__aexit__ = AsyncMock(return_value=False)
    return cm


def _mock_session(status: int = 200, body: Optional[Dict[str, Any]] = None):
    """Create a mock aiohttp.ClientSession."""
    session = AsyncMock()
    session.closed = False
    session.request = MagicMock(return_value=_make_mock_response(status, body))
    session.close = AsyncMock()
    return session


# ---------------------------------------------------------------------------
# Client initialization tests
# ---------------------------------------------------------------------------


class TestClientInit:
    def test_basic_init(self):
        client = VertebraClient("http://localhost:3000")
        assert client.base_url == "http://localhost:3000"
        assert client.api_key is None

    def test_init_with_api_key(self):
        client = VertebraClient("http://localhost:3000", api_key="vbr_test123")
        assert client.api_key == "vbr_test123"

    def test_trailing_slash_stripped(self):
        client = VertebraClient("http://localhost:3000/")
        assert client.base_url == "http://localhost:3000"

    def test_headers_without_api_key(self):
        client = VertebraClient("http://localhost:3000")
        headers = client._headers()
        assert "Authorization" not in headers
        assert headers["Content-Type"] == "application/json"

    def test_headers_with_api_key(self):
        client = VertebraClient("http://localhost:3000", api_key="vbr_abc")
        headers = client._headers()
        assert headers["Authorization"] == "Bearer vbr_abc"


# ---------------------------------------------------------------------------
# Workflow CRUD tests
# ---------------------------------------------------------------------------


SAMPLE_WORKFLOW: WorkflowResource = {
    "id": "wf_001",
    "userId": "user_1",
    "name": "Test Workflow",
    "description": "A test workflow",
    "definition": "{}",
    "status": "draft",
    "createdAt": "2025-01-01T00:00:00Z",
    "updatedAt": "2025-01-01T00:00:00Z",
}


class TestWorkflowCRUD:
    @pytest.mark.asyncio
    async def test_create_workflow(self):
        session = _mock_session(200, SAMPLE_WORKFLOW)
        client = VertebraClient("http://localhost:3000", api_key="vbr_test", session=session)

        result = await client.create_workflow(
            name="Test Workflow",
            definition={},
            user_id="user_1",
            description="A test workflow",
        )

        assert result["id"] == "wf_001"
        assert result["name"] == "Test Workflow"
        session.request.assert_called_once()
        call_args = session.request.call_args
        assert call_args[0][0] == "POST"
        assert call_args[0][1] == "http://localhost:3000/workflows"

    @pytest.mark.asyncio
    async def test_list_workflows(self):
        body = {
            "data": [SAMPLE_WORKFLOW],
            "total": 1,
            "limit": 20,
            "offset": 0,
        }
        session = _mock_session(200, body)
        client = VertebraClient("http://localhost:3000", session=session)

        result = await client.list_workflows(limit=20, offset=0)

        assert result["total"] == 1
        assert len(result["data"]) == 1
        assert result["data"][0]["id"] == "wf_001"

    @pytest.mark.asyncio
    async def test_get_workflow(self):
        session = _mock_session(200, SAMPLE_WORKFLOW)
        client = VertebraClient("http://localhost:3000", session=session)

        result = await client.get_workflow("wf_001")

        assert result["id"] == "wf_001"
        call_args = session.request.call_args
        assert "/workflows/wf_001" in call_args[0][1]

    @pytest.mark.asyncio
    async def test_update_workflow(self):
        updated = {**SAMPLE_WORKFLOW, "name": "Updated Name", "status": "active"}
        session = _mock_session(200, updated)
        client = VertebraClient("http://localhost:3000", session=session)

        result = await client.update_workflow(
            "wf_001", name="Updated Name", status="active"
        )

        assert result["name"] == "Updated Name"
        assert result["status"] == "active"
        call_args = session.request.call_args
        assert call_args[0][0] == "PATCH"
        payload = call_args[1]["json"]
        assert payload["name"] == "Updated Name"
        assert payload["status"] == "active"

    @pytest.mark.asyncio
    async def test_delete_workflow(self):
        body = {"deleted": True, "id": "wf_001"}
        session = _mock_session(200, body)
        client = VertebraClient("http://localhost:3000", session=session)

        result = await client.delete_workflow("wf_001")

        assert result["deleted"] is True
        assert result["id"] == "wf_001"
        call_args = session.request.call_args
        assert call_args[0][0] == "DELETE"

    @pytest.mark.asyncio
    async def test_execute_workflow(self):
        execution = {
            "id": "exec_001",
            "workflowId": "wf_001",
            "status": "running",
            "triggerData": {"key": "value"},
            "startedAt": "2025-01-01T00:00:00Z",
        }
        session = _mock_session(200, execution)
        client = VertebraClient("http://localhost:3000", session=session)

        result = await client.execute_workflow(
            "wf_001", trigger_data={"key": "value"}
        )

        assert result["id"] == "exec_001"
        assert result["status"] == "running"

    @pytest.mark.asyncio
    async def test_list_executions(self):
        body = {
            "data": [
                {
                    "id": "exec_001",
                    "workflowId": "wf_001",
                    "status": "completed",
                    "triggerData": {},
                    "startedAt": "2025-01-01T00:00:00Z",
                }
            ],
            "total": 1,
            "limit": 20,
            "offset": 0,
        }
        session = _mock_session(200, body)
        client = VertebraClient("http://localhost:3000", session=session)

        result = await client.list_executions(workflow_id="wf_001")

        assert result["total"] == 1

    @pytest.mark.asyncio
    async def test_get_execution(self):
        body = {
            "id": "exec_001",
            "workflowId": "wf_001",
            "status": "completed",
            "triggerData": {},
            "startedAt": "2025-01-01T00:00:00Z",
            "events": [
                {
                    "id": "evt_001",
                    "executionId": "exec_001",
                    "type": "step.started",
                    "timestamp": "2025-01-01T00:00:01Z",
                }
            ],
        }
        session = _mock_session(200, body)
        client = VertebraClient("http://localhost:3000", session=session)

        result = await client.get_execution("exec_001")

        assert result["id"] == "exec_001"
        assert len(result["events"]) == 1


# ---------------------------------------------------------------------------
# WorkflowAPI tests
# ---------------------------------------------------------------------------


class TestWorkflowAPI:
    @pytest.mark.asyncio
    async def test_generate_workflow(self):
        body = {
            "sessionId": "sess_001",
            "description": {"steps": []},
            "state": "generated",
        }
        session = _mock_session(200, body)
        client = VertebraClient("http://localhost:3000", session=session)

        result = await client.generate_workflow("Create an order pipeline")

        assert result["sessionId"] == "sess_001"
        call_args = session.request.call_args
        payload = call_args[1]["json"]
        assert payload["description"] == "Create an order pipeline"

    @pytest.mark.asyncio
    async def test_refine_workflow(self):
        body = {
            "sessionId": "sess_001",
            "description": {"steps": ["refined"]},
            "state": "refined",
        }
        session = _mock_session(200, body)
        client = VertebraClient("http://localhost:3000", session=session)

        result = await client.refine_workflow("sess_001", "Add error handling")

        assert result["sessionId"] == "sess_001"

    @pytest.mark.asyncio
    async def test_accept_description(self):
        body = {
            "sessionId": "sess_001",
            "wdl": {"steps": []},
            "description": {"steps": []},
            "state": "accepted",
            "validation": {"valid": True},
        }
        session = _mock_session(200, body)
        client = VertebraClient("http://localhost:3000", session=session)

        result = await client.accept_description("sess_001")

        assert result["sessionId"] == "sess_001"
        assert result["wdl"] is not None

    @pytest.mark.asyncio
    async def test_list_permissions(self):
        body = {"data": [], "workflowId": "wf_001"}
        session = _mock_session(200, body)
        client = VertebraClient("http://localhost:3000", session=session)

        result = await client.list_permissions("wf_001")

        assert result["workflowId"] == "wf_001"

    @pytest.mark.asyncio
    async def test_grant_permission(self):
        body = {"userId": "user_2", "permission": "execute", "workflowId": "wf_001"}
        session = _mock_session(200, body)
        client = VertebraClient("http://localhost:3000", session=session)

        result = await client.grant_permission(
            "wf_001", "user_2", "execute", "user_1"
        )

        assert result["userId"] == "user_2"

    @pytest.mark.asyncio
    async def test_revoke_permission(self):
        body = {
            "revoked": True,
            "userId": "user_2",
            "workflowId": "wf_001",
            "permission": "execute",
        }
        session = _mock_session(200, body)
        client = VertebraClient("http://localhost:3000", session=session)

        result = await client.revoke_permission("wf_001", "user_2", "execute")

        assert result["revoked"] is True

    @pytest.mark.asyncio
    async def test_list_workflow_executions(self):
        body = {
            "data": [],
            "total": 0,
            "limit": 20,
            "offset": 0,
            "workflowId": "wf_001",
        }
        session = _mock_session(200, body)
        client = VertebraClient("http://localhost:3000", session=session)

        result = await client.list_workflow_executions("wf_001")

        assert result["workflowId"] == "wf_001"


# ---------------------------------------------------------------------------
# IntegrationHub tests
# ---------------------------------------------------------------------------


class TestIntegrationHub:
    @pytest.mark.asyncio
    async def test_health(self):
        body = {"status": "ok", "timestamp": "2025-01-01T00:00:00Z"}
        session = _mock_session(200, body)
        client = VertebraClient("http://localhost:3000", api_key="vbr_test", session=session)

        result = await client.health()

        assert result["status"] == "ok"

    @pytest.mark.asyncio
    async def test_list_integrations(self):
        body = {
            "data": [
                {
                    "name": "slack",
                    "displayName": "Slack",
                    "description": "Slack integration",
                    "authType": "oauth2",
                    "scopes": ["chat:write"],
                    "connected": False,
                }
            ]
        }
        session = _mock_session(200, body)
        client = VertebraClient("http://localhost:3000", api_key="vbr_test", session=session)

        result = await client.list_integrations()

        assert len(result["data"]) == 1
        assert result["data"][0]["name"] == "slack"

    @pytest.mark.asyncio
    async def test_get_integration(self):
        body = {
            "name": "slack",
            "displayName": "Slack",
            "description": "Slack integration",
            "authType": "oauth2",
            "scopes": ["chat:write"],
            "connected": True,
        }
        session = _mock_session(200, body)
        client = VertebraClient("http://localhost:3000", api_key="vbr_test", session=session)

        result = await client.get_integration("slack")

        assert result["name"] == "slack"
        assert result["connected"] is True

    @pytest.mark.asyncio
    async def test_initiate_oauth(self):
        body = {
            "authorizationUrl": "https://slack.com/oauth/authorize?...",
            "state": "state_abc",
        }
        session = _mock_session(200, body)
        client = VertebraClient("http://localhost:3000", api_key="vbr_test", session=session)

        result = await client.initiate_oauth("slack", "user_1")

        assert result["authorizationUrl"].startswith("https://")
        assert result["state"] == "state_abc"

    @pytest.mark.asyncio
    async def test_oauth_callback(self):
        body = {
            "success": True,
            "integrationName": "slack",
            "userId": "user_1",
        }
        session = _mock_session(200, body)
        client = VertebraClient("http://localhost:3000", session=session)

        result = await client.oauth_callback("slack", code="auth_code", state="state_abc")

        assert result["success"] is True

    @pytest.mark.asyncio
    async def test_refresh_oauth(self):
        body = {"success": True, "integrationName": "slack", "userId": "user_1"}
        session = _mock_session(200, body)
        client = VertebraClient("http://localhost:3000", api_key="vbr_test", session=session)

        result = await client.refresh_oauth("slack", "user_1")

        assert result["success"] is True

    @pytest.mark.asyncio
    async def test_disconnect_integration(self):
        body = {"success": True, "integrationName": "slack", "userId": "user_1"}
        session = _mock_session(200, body)
        client = VertebraClient("http://localhost:3000", api_key="vbr_test", session=session)

        result = await client.disconnect_integration("slack", "user_1")

        assert result["success"] is True


# ---------------------------------------------------------------------------
# Error handling tests
# ---------------------------------------------------------------------------


class TestErrorHandling:
    @pytest.mark.asyncio
    async def test_api_error_raised(self):
        error_body = {
            "error": {
                "code": "NOT_FOUND",
                "message": "Workflow not found",
            }
        }
        session = _mock_session(404, error_body)
        client = VertebraClient("http://localhost:3000", session=session)

        with pytest.raises(VertebraAPIError) as exc_info:
            await client.get_workflow("nonexistent")

        err = exc_info.value
        assert err.status_code == 404
        assert err.code == "NOT_FOUND"
        assert "Workflow not found" in err.message

    @pytest.mark.asyncio
    async def test_api_error_with_details(self):
        error_body = {
            "error": {
                "code": "VALIDATION_ERROR",
                "message": "Invalid input",
                "details": {"field": "name", "issue": "required"},
            }
        }
        session = _mock_session(400, error_body)
        client = VertebraClient("http://localhost:3000", session=session)

        with pytest.raises(VertebraAPIError) as exc_info:
            await client.create_workflow(name="", definition={}, user_id="u1")

        assert exc_info.value.details == {"field": "name", "issue": "required"}

    @pytest.mark.asyncio
    async def test_api_error_500(self):
        error_body = {
            "error": {
                "code": "INTERNAL_ERROR",
                "message": "Something went wrong",
            }
        }
        session = _mock_session(500, error_body)
        client = VertebraClient("http://localhost:3000", session=session)

        with pytest.raises(VertebraAPIError) as exc_info:
            await client.list_workflows()

        assert exc_info.value.status_code == 500

    @pytest.mark.asyncio
    async def test_connection_error(self):
        import aiohttp

        session = AsyncMock()
        session.closed = False
        session.request = MagicMock(side_effect=aiohttp.ClientError("Connection refused"))
        session.close = AsyncMock()

        client = VertebraClient("http://localhost:9999", session=session)

        with pytest.raises(VertebraConnectionError):
            await client.get_workflow("wf_001")

    def test_vertebra_error_hierarchy(self):
        """VertebraAPIError and VertebraConnectionError are VertebraError subclasses."""
        assert issubclass(VertebraAPIError, VertebraError)
        assert issubclass(VertebraConnectionError, VertebraError)

    def test_api_error_str(self):
        err = VertebraAPIError(404, "NOT_FOUND", "Workflow not found")
        assert "404" in str(err)
        assert "NOT_FOUND" in str(err)
        assert "Workflow not found" in str(err)


# ---------------------------------------------------------------------------
# Type definitions tests
# ---------------------------------------------------------------------------


class TestTypes:
    def test_workflow_resource_fields(self):
        """WorkflowResource TypedDict has the expected keys."""
        wf: WorkflowResource = SAMPLE_WORKFLOW
        assert "id" in wf
        assert "userId" in wf
        assert "name" in wf
        assert "description" in wf
        assert "definition" in wf
        assert "status" in wf
        assert "createdAt" in wf
        assert "updatedAt" in wf

    def test_workflow_status_values(self):
        """Verify that valid status values are accepted."""
        for status in ("draft", "active", "paused", "archived"):
            wf: WorkflowResource = {**SAMPLE_WORKFLOW, "status": status}  # type: ignore
            assert wf["status"] == status


# ---------------------------------------------------------------------------
# Decorator tests
# ---------------------------------------------------------------------------


class TestDecorators:
    def setup_method(self):
        clear_registrations()

    def test_define_api_registers(self):
        @define_api(name="test_api", description="A test API")
        async def handler(req):
            return {"ok": True}

        apis = get_registered_apis()
        assert len(apis) == 1
        assert apis[0]["name"] == "test_api"
        assert apis[0]["description"] == "A test API"
        assert apis[0]["method"] == "POST"
        assert apis[0]["path"] == "/test_api"
        assert apis[0]["handler"] is handler

    def test_define_api_custom_method_and_path(self):
        @define_api(name="get_items", method="GET", path="/items")
        async def handler(req):
            return []

        apis = get_registered_apis()
        assert apis[0]["method"] == "GET"
        assert apis[0]["path"] == "/items"

    def test_define_trigger_registers(self):
        @define_trigger(name="on_order", event="order.created", description="New order")
        async def handler(event_data):
            pass

        triggers = get_registered_triggers()
        assert len(triggers) == 1
        assert triggers[0]["name"] == "on_order"
        assert triggers[0]["event"] == "order.created"
        assert triggers[0]["description"] == "New order"
        assert triggers[0]["handler"] is handler

    def test_multiple_registrations(self):
        @define_api(name="api1")
        async def h1(req):
            pass

        @define_api(name="api2")
        async def h2(req):
            pass

        @define_trigger(name="t1", event="e1")
        async def t1(data):
            pass

        assert len(get_registered_apis()) == 2
        assert len(get_registered_triggers()) == 1

    def test_clear_registrations(self):
        @define_api(name="temp")
        async def h(req):
            pass

        @define_trigger(name="temp_t", event="e")
        async def t(data):
            pass

        assert len(get_registered_apis()) == 1
        assert len(get_registered_triggers()) == 1

        clear_registrations()

        assert len(get_registered_apis()) == 0
        assert len(get_registered_triggers()) == 0

    def test_decorator_attaches_metadata(self):
        @define_api(name="meta_test")
        async def handler(req):
            pass

        assert hasattr(handler, "_vertebra_api")
        assert handler._vertebra_api["name"] == "meta_test"

    def test_trigger_attaches_metadata(self):
        @define_trigger(name="meta_trigger", event="test.event")
        async def handler(data):
            pass

        assert hasattr(handler, "_vertebra_trigger")
        assert handler._vertebra_trigger["event"] == "test.event"


# ---------------------------------------------------------------------------
# Context manager tests
# ---------------------------------------------------------------------------


class TestContextManager:
    @pytest.mark.asyncio
    async def test_context_manager(self):
        session = _mock_session(200, {"status": "ok", "timestamp": "2025-01-01T00:00:00Z"})
        async with VertebraClient("http://localhost:3000", session=session) as client:
            result = await client.health()
            assert result["status"] == "ok"
