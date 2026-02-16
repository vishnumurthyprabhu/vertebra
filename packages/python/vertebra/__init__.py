"""
Vertebra Python SDK — async client for the Vertebra durable workflow engine.

Usage:
    from vertebra import VertebraClient

    async with VertebraClient("http://localhost:3000", api_key="vbr_...") as client:
        workflows = await client.list_workflows()
"""

from .client import VertebraClient
from .decorators import (
    clear_registrations,
    define_api,
    define_trigger,
    get_registered_apis,
    get_registered_triggers,
)
from .errors import VertebraAPIError, VertebraConnectionError, VertebraError
from .types import (
    AcceptDescriptionResponse,
    CreateWorkflowRequest,
    DeleteWorkflowResponse,
    DisconnectResponse,
    ErrorResponse,
    ExecuteWorkflowRequest,
    ExecutionEventResource,
    ExecutionResource,
    GenerateWorkflowRequest,
    GenerateWorkflowResponse,
    GetExecutionResponse,
    GrantPermissionRequest,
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
    RefineWorkflowRequest,
    RefineWorkflowResponse,
    RevokePermissionRequest,
    RevokePermissionResponse,
    WorkflowResource,
    WorkflowStatus,
)

__version__ = "0.1.0"

__all__ = [
    # Client
    "VertebraClient",
    # Errors
    "VertebraError",
    "VertebraAPIError",
    "VertebraConnectionError",
    # Decorators
    "define_api",
    "define_trigger",
    "get_registered_apis",
    "get_registered_triggers",
    "clear_registrations",
    # Types
    "AcceptDescriptionResponse",
    "CreateWorkflowRequest",
    "DeleteWorkflowResponse",
    "DisconnectResponse",
    "ErrorResponse",
    "ExecuteWorkflowRequest",
    "ExecutionEventResource",
    "ExecutionResource",
    "GenerateWorkflowRequest",
    "GenerateWorkflowResponse",
    "GetExecutionResponse",
    "GrantPermissionRequest",
    "HealthCheckResponse",
    "IntegrationInfo",
    "ListExecutionsResponse",
    "ListIntegrationsResponse",
    "ListPermissionsResponse",
    "ListWorkflowExecutionsResponse",
    "ListWorkflowsResponse",
    "OAuthCallbackResponse",
    "OAuthInitiateResponse",
    "OAuthRefreshResponse",
    "RefineWorkflowRequest",
    "RefineWorkflowResponse",
    "RevokePermissionRequest",
    "RevokePermissionResponse",
    "WorkflowResource",
    "WorkflowStatus",
]
