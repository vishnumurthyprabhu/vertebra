"""
TypedDict definitions for all Vertebra protocol types.

These mirror the TypeScript interfaces defined in packages/core/src/protocol/types.ts.
"""

from typing import Any, List, Literal, Optional, TypedDict


# ---------------------------------------------------------------------------
# Common types
# ---------------------------------------------------------------------------


class ErrorDetail(TypedDict):
    code: str
    message: str
    details: Any


class ErrorResponse(TypedDict):
    error: ErrorDetail


class PaginationParams(TypedDict, total=False):
    limit: int
    offset: int


# ---------------------------------------------------------------------------
# Workflow resource
# ---------------------------------------------------------------------------

WorkflowStatus = Literal["draft", "active", "paused", "archived"]


class WorkflowResource(TypedDict):
    id: str
    userId: str
    name: str
    description: str
    definition: str
    status: WorkflowStatus
    createdAt: str
    updatedAt: str


class ExecutionResource(TypedDict, total=False):
    id: str
    workflowId: str
    status: str
    triggerData: dict[str, Any]
    result: Any
    error: str
    startedAt: str
    completedAt: str


class ExecutionEventResource(TypedDict, total=False):
    id: str
    executionId: str
    type: str
    stepId: str
    data: Any
    timestamp: str


# ---------------------------------------------------------------------------
# VertebraRouter request/response types
# ---------------------------------------------------------------------------


class CreateWorkflowRequest(TypedDict, total=False):
    name: str  # required
    description: str
    definition: Any  # required
    userId: str  # required


class ListWorkflowsResponse(TypedDict):
    data: List[WorkflowResource]
    total: int
    limit: int
    offset: int


class DeleteWorkflowResponse(TypedDict):
    deleted: bool
    id: str


class ExecuteWorkflowRequest(TypedDict, total=False):
    triggerData: dict[str, Any]
    userId: str


class ListExecutionsResponse(TypedDict):
    data: List[ExecutionResource]
    total: int
    limit: int
    offset: int


class GetExecutionResponse(ExecutionResource):
    events: List[ExecutionEventResource]


# ---------------------------------------------------------------------------
# WorkflowAPIRouter request/response types
# ---------------------------------------------------------------------------


class GenerateWorkflowRequest(TypedDict, total=False):
    description: str  # required
    sessionId: str


class GenerateWorkflowResponse(TypedDict):
    sessionId: str
    description: Any
    state: Any


class RefineWorkflowRequest(TypedDict):
    sessionId: str
    feedback: str


class RefineWorkflowResponse(TypedDict):
    sessionId: str
    description: Any
    state: Any


class AcceptDescriptionRequest(TypedDict):
    sessionId: str


class ValidationInfo(TypedDict, total=False):
    valid: bool
    stage: str
    errors: List[Any]


class AcceptDescriptionResponse(TypedDict, total=False):
    sessionId: str
    wdl: Any
    description: Any
    state: Any
    validation: ValidationInfo


class ListPermissionsResponse(TypedDict):
    data: List[Any]
    workflowId: str


class GrantPermissionRequest(TypedDict):
    userId: str
    permission: str
    grantedBy: str


class RevokePermissionRequest(TypedDict):
    userId: str
    permission: str


class RevokePermissionResponse(TypedDict):
    revoked: bool
    userId: str
    workflowId: str
    permission: str


class ListWorkflowExecutionsResponse(TypedDict):
    data: List[ExecutionResource]
    total: int
    limit: int
    offset: int
    workflowId: str


# ---------------------------------------------------------------------------
# IntegrationHubRouter request/response types
# ---------------------------------------------------------------------------


class IntegrationInfo(TypedDict, total=False):
    name: str
    displayName: str
    description: str
    icon: str
    authType: str
    scopes: List[str]
    connected: bool


class HealthCheckResponse(TypedDict):
    status: str
    timestamp: str


class ListIntegrationsResponse(TypedDict):
    data: List[IntegrationInfo]


class OAuthInitiateResponse(TypedDict):
    authorizationUrl: str
    state: str


class OAuthCallbackResponse(TypedDict, total=False):
    success: bool
    integrationName: str
    userId: str
    error: str


class OAuthRefreshResponse(TypedDict):
    success: bool
    integrationName: str
    userId: str


class DisconnectResponse(TypedDict):
    success: bool
    integrationName: str
    userId: str
