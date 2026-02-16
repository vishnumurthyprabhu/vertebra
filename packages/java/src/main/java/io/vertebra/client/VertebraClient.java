package io.vertebra.client;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.vertebra.exception.VertebraApiException;
import io.vertebra.exception.VertebraConnectionException;
import io.vertebra.exception.VertebraException;
import io.vertebra.model.*;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.Objects;
import java.util.StringJoiner;
import java.util.concurrent.CompletableFuture;

/**
 * Java client for the Vertebra durable workflow engine HTTP API.
 *
 * <p>Provides synchronous and asynchronous (CompletableFuture) methods for all 22
 * protocol endpoints across VertebraRouter, WorkflowAPIRouter, and IntegrationHubRouter.
 *
 * <p>Usage:
 * <pre>{@code
 * var client = new VertebraClient("http://localhost:3000", "vbr_my_api_key");
 *
 * // Sync
 * WorkflowResource wf = client.createWorkflow("My Workflow", null, "{}", "user-1");
 *
 * // Async
 * client.createWorkflowAsync("My Workflow", null, "{}", "user-1")
 *     .thenAccept(workflow -> System.out.println(workflow.getId()));
 * }</pre>
 */
public class VertebraClient {

    private final String baseUrl;
    private final String apiKey;
    private final HttpClient httpClient;
    private final ObjectMapper objectMapper;
    private final Duration timeout;

    /**
     * Create a new VertebraClient.
     *
     * @param baseUrl the base URL of the Vertebra API (e.g. "http://localhost:3000")
     * @param apiKey  the API key (format: "vbr_...")
     */
    public VertebraClient(String baseUrl, String apiKey) {
        this(baseUrl, apiKey, Duration.ofSeconds(30));
    }

    /**
     * Create a new VertebraClient with a custom timeout.
     *
     * @param baseUrl the base URL of the Vertebra API
     * @param apiKey  the API key
     * @param timeout request timeout duration
     */
    public VertebraClient(String baseUrl, String apiKey, Duration timeout) {
        this.baseUrl = Objects.requireNonNull(baseUrl, "baseUrl must not be null")
                .replaceAll("/+$", "");
        this.apiKey = Objects.requireNonNull(apiKey, "apiKey must not be null");
        this.timeout = Objects.requireNonNull(timeout, "timeout must not be null");
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(timeout)
                .build();
        this.objectMapper = new ObjectMapper()
                .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);
    }

    // -----------------------------------------------------------------------
    // VertebraRouter — 8 endpoints
    // -----------------------------------------------------------------------

    // 1. POST /workflows — Create workflow

    /**
     * Create a new workflow.
     */
    public WorkflowResource createWorkflow(String name, String description,
                                           Object definition, String userId) {
        var body = new java.util.HashMap<String, Object>();
        body.put("name", name);
        body.put("definition", definition);
        body.put("userId", userId);
        if (description != null) body.put("description", description);
        return post("/workflows", body, WorkflowResource.class);
    }

    public CompletableFuture<WorkflowResource> createWorkflowAsync(
            String name, String description, Object definition, String userId) {
        var body = new java.util.HashMap<String, Object>();
        body.put("name", name);
        body.put("definition", definition);
        body.put("userId", userId);
        if (description != null) body.put("description", description);
        return postAsync("/workflows", body, WorkflowResource.class);
    }

    // 2. GET /workflows — List workflows

    /**
     * List workflows with optional pagination and userId filter.
     */
    public PaginatedList<WorkflowResource> listWorkflows(String userId, Integer limit, Integer offset) {
        String query = buildQuery(
                "userId", userId,
                "limit", limit != null ? limit.toString() : null,
                "offset", offset != null ? offset.toString() : null
        );
        return get("/workflows" + query, new TypeReference<PaginatedList<WorkflowResource>>() {});
    }

    public PaginatedList<WorkflowResource> listWorkflows() {
        return listWorkflows(null, null, null);
    }

    public CompletableFuture<PaginatedList<WorkflowResource>> listWorkflowsAsync(
            String userId, Integer limit, Integer offset) {
        String query = buildQuery(
                "userId", userId,
                "limit", limit != null ? limit.toString() : null,
                "offset", offset != null ? offset.toString() : null
        );
        return getAsync("/workflows" + query, new TypeReference<PaginatedList<WorkflowResource>>() {});
    }

    // 3. GET /workflows/:id — Get workflow

    /**
     * Get a single workflow by ID.
     */
    public WorkflowResource getWorkflow(String id) {
        return get("/workflows/" + enc(id), WorkflowResource.class);
    }

    public CompletableFuture<WorkflowResource> getWorkflowAsync(String id) {
        return getAsync("/workflows/" + enc(id), WorkflowResource.class);
    }

    // 4. PATCH /workflows/:id — Update workflow

    /**
     * Update a workflow. All fields are optional.
     */
    public WorkflowResource updateWorkflow(String id, String name, String description,
                                           Object definition, WorkflowStatus status) {
        var body = new java.util.HashMap<String, Object>();
        if (name != null) body.put("name", name);
        if (description != null) body.put("description", description);
        if (definition != null) body.put("definition", definition);
        if (status != null) body.put("status", status.getValue());
        return patch("/workflows/" + enc(id), body, WorkflowResource.class);
    }

    public CompletableFuture<WorkflowResource> updateWorkflowAsync(
            String id, String name, String description, Object definition, WorkflowStatus status) {
        var body = new java.util.HashMap<String, Object>();
        if (name != null) body.put("name", name);
        if (description != null) body.put("description", description);
        if (definition != null) body.put("definition", definition);
        if (status != null) body.put("status", status.getValue());
        return patchAsync("/workflows/" + enc(id), body, WorkflowResource.class);
    }

    // 5. DELETE /workflows/:id — Delete workflow

    /**
     * Delete a workflow by ID.
     */
    public DeleteWorkflowResponse deleteWorkflow(String id) {
        return delete("/workflows/" + enc(id), DeleteWorkflowResponse.class);
    }

    public CompletableFuture<DeleteWorkflowResponse> deleteWorkflowAsync(String id) {
        return deleteAsync("/workflows/" + enc(id), DeleteWorkflowResponse.class);
    }

    // 6. POST /workflows/:id/execute — Execute workflow

    /**
     * Trigger execution of a workflow.
     */
    public ExecutionResource executeWorkflow(String id, Map<String, Object> triggerData, String userId) {
        var body = new java.util.HashMap<String, Object>();
        if (triggerData != null) body.put("triggerData", triggerData);
        if (userId != null) body.put("userId", userId);
        return post("/workflows/" + enc(id) + "/execute", body, ExecutionResource.class);
    }

    public CompletableFuture<ExecutionResource> executeWorkflowAsync(
            String id, Map<String, Object> triggerData, String userId) {
        var body = new java.util.HashMap<String, Object>();
        if (triggerData != null) body.put("triggerData", triggerData);
        if (userId != null) body.put("userId", userId);
        return postAsync("/workflows/" + enc(id) + "/execute", body, ExecutionResource.class);
    }

    // 7. GET /executions — List executions

    /**
     * List executions with optional workflowId filter and pagination.
     */
    public PaginatedList<ExecutionResource> listExecutions(String workflowId, Integer limit, Integer offset) {
        String query = buildQuery(
                "workflowId", workflowId,
                "limit", limit != null ? limit.toString() : null,
                "offset", offset != null ? offset.toString() : null
        );
        return get("/executions" + query, new TypeReference<PaginatedList<ExecutionResource>>() {});
    }

    public PaginatedList<ExecutionResource> listExecutions() {
        return listExecutions(null, null, null);
    }

    public CompletableFuture<PaginatedList<ExecutionResource>> listExecutionsAsync(
            String workflowId, Integer limit, Integer offset) {
        String query = buildQuery(
                "workflowId", workflowId,
                "limit", limit != null ? limit.toString() : null,
                "offset", offset != null ? offset.toString() : null
        );
        return getAsync("/executions" + query, new TypeReference<PaginatedList<ExecutionResource>>() {});
    }

    // 8. GET /executions/:id — Get execution

    /**
     * Get a single execution with its events.
     */
    public GetExecutionResponse getExecution(String id) {
        return get("/executions/" + enc(id), GetExecutionResponse.class);
    }

    public CompletableFuture<GetExecutionResponse> getExecutionAsync(String id) {
        return getAsync("/executions/" + enc(id), GetExecutionResponse.class);
    }

    // -----------------------------------------------------------------------
    // WorkflowAPIRouter — 7 endpoints
    // -----------------------------------------------------------------------

    // 9. POST /workflows/generate — Generate workflow from NL

    /**
     * Generate a workflow from a natural language description.
     */
    public GenerateWorkflowResponse generateWorkflow(String description, String sessionId) {
        var body = new java.util.HashMap<String, Object>();
        body.put("description", description);
        if (sessionId != null) body.put("sessionId", sessionId);
        return post("/workflows/generate", body, GenerateWorkflowResponse.class);
    }

    public CompletableFuture<GenerateWorkflowResponse> generateWorkflowAsync(
            String description, String sessionId) {
        var body = new java.util.HashMap<String, Object>();
        body.put("description", description);
        if (sessionId != null) body.put("sessionId", sessionId);
        return postAsync("/workflows/generate", body, GenerateWorkflowResponse.class);
    }

    // 10. POST /workflows/generate/refine — Refine generated workflow

    /**
     * Refine a previously generated workflow description.
     */
    public GenerateWorkflowResponse refineWorkflow(String sessionId, String feedback) {
        var body = Map.of("sessionId", sessionId, "feedback", feedback);
        return post("/workflows/generate/refine", body, GenerateWorkflowResponse.class);
    }

    public CompletableFuture<GenerateWorkflowResponse> refineWorkflowAsync(
            String sessionId, String feedback) {
        var body = Map.of("sessionId", sessionId, "feedback", feedback);
        return postAsync("/workflows/generate/refine", body, GenerateWorkflowResponse.class);
    }

    // 11. POST /workflows/generate/accept — Accept and generate WDL

    /**
     * Accept the current description and generate WDL.
     */
    public AcceptDescriptionResponse acceptDescription(String sessionId) {
        var body = Map.of("sessionId", (Object) sessionId);
        return post("/workflows/generate/accept", body, AcceptDescriptionResponse.class);
    }

    public CompletableFuture<AcceptDescriptionResponse> acceptDescriptionAsync(String sessionId) {
        var body = Map.of("sessionId", (Object) sessionId);
        return postAsync("/workflows/generate/accept", body, AcceptDescriptionResponse.class);
    }

    // 12. GET /workflows/:id/permissions — List permissions

    /**
     * List permission grants for a workflow.
     */
    public ListPermissionsResponse listPermissions(String workflowId, String userId) {
        String query = buildQuery("userId", userId);
        return get("/workflows/" + enc(workflowId) + "/permissions" + query,
                ListPermissionsResponse.class);
    }

    public ListPermissionsResponse listPermissions(String workflowId) {
        return listPermissions(workflowId, null);
    }

    public CompletableFuture<ListPermissionsResponse> listPermissionsAsync(
            String workflowId, String userId) {
        String query = buildQuery("userId", userId);
        return getAsync("/workflows/" + enc(workflowId) + "/permissions" + query,
                ListPermissionsResponse.class);
    }

    // 13. POST /workflows/:id/permissions/grant — Grant permission

    /**
     * Grant a permission for a user on a workflow.
     */
    public Object grantPermission(String workflowId, String userId,
                                  String permission, String grantedBy) {
        var body = Map.of("userId", userId, "permission", permission, "grantedBy", grantedBy);
        return post("/workflows/" + enc(workflowId) + "/permissions/grant", body, Object.class);
    }

    public CompletableFuture<Object> grantPermissionAsync(
            String workflowId, String userId, String permission, String grantedBy) {
        var body = Map.of("userId", userId, "permission", permission, "grantedBy", grantedBy);
        return postAsync("/workflows/" + enc(workflowId) + "/permissions/grant", body, Object.class);
    }

    // 14. POST /workflows/:id/permissions/revoke — Revoke permission

    /**
     * Revoke a permission for a user on a workflow.
     */
    public RevokePermissionResponse revokePermission(String workflowId, String userId, String permission) {
        var body = Map.of("userId", userId, "permission", permission);
        return post("/workflows/" + enc(workflowId) + "/permissions/revoke",
                body, RevokePermissionResponse.class);
    }

    public CompletableFuture<RevokePermissionResponse> revokePermissionAsync(
            String workflowId, String userId, String permission) {
        var body = Map.of("userId", userId, "permission", permission);
        return postAsync("/workflows/" + enc(workflowId) + "/permissions/revoke",
                body, RevokePermissionResponse.class);
    }

    // 15. GET /workflows/:id/executions — List workflow executions

    /**
     * List executions for a specific workflow.
     */
    public WorkflowExecutionsList listWorkflowExecutions(String workflowId, Integer limit, Integer offset) {
        String query = buildQuery(
                "limit", limit != null ? limit.toString() : null,
                "offset", offset != null ? offset.toString() : null
        );
        return get("/workflows/" + enc(workflowId) + "/executions" + query,
                WorkflowExecutionsList.class);
    }

    public WorkflowExecutionsList listWorkflowExecutions(String workflowId) {
        return listWorkflowExecutions(workflowId, null, null);
    }

    public CompletableFuture<WorkflowExecutionsList> listWorkflowExecutionsAsync(
            String workflowId, Integer limit, Integer offset) {
        String query = buildQuery(
                "limit", limit != null ? limit.toString() : null,
                "offset", offset != null ? offset.toString() : null
        );
        return getAsync("/workflows/" + enc(workflowId) + "/executions" + query,
                WorkflowExecutionsList.class);
    }

    // -----------------------------------------------------------------------
    // IntegrationHubRouter — 7 endpoints
    // -----------------------------------------------------------------------

    // 16. GET /health — Hub health check

    /**
     * Check the health of the integration hub.
     */
    public HealthCheckResponse healthCheck() {
        return get("/health", HealthCheckResponse.class);
    }

    public CompletableFuture<HealthCheckResponse> healthCheckAsync() {
        return getAsync("/health", HealthCheckResponse.class);
    }

    // 17. GET /integrations — List integrations

    /**
     * List available integrations.
     */
    public ListIntegrationsResponse listIntegrations() {
        return get("/integrations", ListIntegrationsResponse.class);
    }

    public CompletableFuture<ListIntegrationsResponse> listIntegrationsAsync() {
        return getAsync("/integrations", ListIntegrationsResponse.class);
    }

    // 18. GET /integrations/:name — Get integration details

    /**
     * Get integration details by name.
     */
    public IntegrationInfo getIntegration(String name) {
        return get("/integrations/" + enc(name), IntegrationInfo.class);
    }

    public CompletableFuture<IntegrationInfo> getIntegrationAsync(String name) {
        return getAsync("/integrations/" + enc(name), IntegrationInfo.class);
    }

    // 19. POST /integrations/:name/oauth/initiate — Start OAuth flow

    /**
     * Initiate an OAuth authorization flow for an integration.
     */
    public OAuthInitiateResponse oauthInitiate(String integrationName, String userId) {
        String query = buildQuery("userId", userId);
        return post("/integrations/" + enc(integrationName) + "/oauth/initiate" + query,
                Map.of(), OAuthInitiateResponse.class);
    }

    public CompletableFuture<OAuthInitiateResponse> oauthInitiateAsync(
            String integrationName, String userId) {
        String query = buildQuery("userId", userId);
        return postAsync("/integrations/" + enc(integrationName) + "/oauth/initiate" + query,
                Map.of(), OAuthInitiateResponse.class);
    }

    // 20. GET /integrations/:name/oauth/callback — OAuth callback

    /**
     * Handle OAuth provider callback.
     */
    public OAuthCallbackResponse oauthCallback(String integrationName,
                                               String code, String state, String error) {
        String query = buildQuery("code", code, "state", state, "error", error);
        return get("/integrations/" + enc(integrationName) + "/oauth/callback" + query,
                OAuthCallbackResponse.class);
    }

    public CompletableFuture<OAuthCallbackResponse> oauthCallbackAsync(
            String integrationName, String code, String state, String error) {
        String query = buildQuery("code", code, "state", state, "error", error);
        return getAsync("/integrations/" + enc(integrationName) + "/oauth/callback" + query,
                OAuthCallbackResponse.class);
    }

    // 21. POST /integrations/:name/oauth/refresh — Refresh token

    /**
     * Force refresh an OAuth token for an integration.
     */
    public OAuthRefreshResponse oauthRefresh(String integrationName, String userId) {
        String query = buildQuery("userId", userId);
        return post("/integrations/" + enc(integrationName) + "/oauth/refresh" + query,
                Map.of(), OAuthRefreshResponse.class);
    }

    public CompletableFuture<OAuthRefreshResponse> oauthRefreshAsync(
            String integrationName, String userId) {
        String query = buildQuery("userId", userId);
        return postAsync("/integrations/" + enc(integrationName) + "/oauth/refresh" + query,
                Map.of(), OAuthRefreshResponse.class);
    }

    // 22. DELETE /integrations/:name/disconnect — Disconnect integration

    /**
     * Remove stored tokens and disconnect an integration.
     */
    public DisconnectResponse disconnectIntegration(String integrationName, String userId) {
        String query = buildQuery("userId", userId);
        return delete("/integrations/" + enc(integrationName) + "/disconnect" + query,
                DisconnectResponse.class);
    }

    public CompletableFuture<DisconnectResponse> disconnectIntegrationAsync(
            String integrationName, String userId) {
        String query = buildQuery("userId", userId);
        return deleteAsync("/integrations/" + enc(integrationName) + "/disconnect" + query,
                DisconnectResponse.class);
    }

    // -----------------------------------------------------------------------
    // Accessors
    // -----------------------------------------------------------------------

    /** Returns the base URL this client is configured with. */
    public String getBaseUrl() { return baseUrl; }

    /** Returns the ObjectMapper used for JSON serialization. */
    public ObjectMapper getObjectMapper() { return objectMapper; }

    // -----------------------------------------------------------------------
    // HTTP helpers — sync
    // -----------------------------------------------------------------------

    private <T> T get(String path, Class<T> responseType) {
        return execute(buildRequest(path, "GET", null), responseType);
    }

    private <T> T get(String path, TypeReference<T> responseType) {
        return execute(buildRequest(path, "GET", null), responseType);
    }

    private <T> T post(String path, Object body, Class<T> responseType) {
        return execute(buildRequest(path, "POST", body), responseType);
    }

    private <T> T patch(String path, Object body, Class<T> responseType) {
        return execute(buildRequest(path, "PATCH", body), responseType);
    }

    private <T> T delete(String path, Class<T> responseType) {
        return execute(buildRequest(path, "DELETE", null), responseType);
    }

    // -----------------------------------------------------------------------
    // HTTP helpers — async
    // -----------------------------------------------------------------------

    private <T> CompletableFuture<T> getAsync(String path, Class<T> responseType) {
        return executeAsync(buildRequest(path, "GET", null), responseType);
    }

    private <T> CompletableFuture<T> getAsync(String path, TypeReference<T> responseType) {
        return executeAsync(buildRequest(path, "GET", null), responseType);
    }

    private <T> CompletableFuture<T> postAsync(String path, Object body, Class<T> responseType) {
        return executeAsync(buildRequest(path, "POST", body), responseType);
    }

    private <T> CompletableFuture<T> patchAsync(String path, Object body, Class<T> responseType) {
        return executeAsync(buildRequest(path, "PATCH", body), responseType);
    }

    private <T> CompletableFuture<T> deleteAsync(String path, Class<T> responseType) {
        return executeAsync(buildRequest(path, "DELETE", null), responseType);
    }

    // -----------------------------------------------------------------------
    // Core request/response handling
    // -----------------------------------------------------------------------

    private HttpRequest buildRequest(String path, String method, Object body) {
        try {
            var builder = HttpRequest.newBuilder()
                    .uri(URI.create(baseUrl + path))
                    .header("Authorization", "Bearer " + apiKey)
                    .header("Content-Type", "application/json")
                    .header("Accept", "application/json")
                    .timeout(timeout);

            if (body != null) {
                String json = objectMapper.writeValueAsString(body);
                builder.method(method, HttpRequest.BodyPublishers.ofString(json));
            } else if ("POST".equals(method) || "PATCH".equals(method)) {
                builder.method(method, HttpRequest.BodyPublishers.ofString("{}"));
            } else {
                builder.method(method, HttpRequest.BodyPublishers.noBody());
            }

            return builder.build();
        } catch (IOException e) {
            throw new VertebraException("Failed to serialize request body", e);
        }
    }

    private <T> T execute(HttpRequest request, Class<T> responseType) {
        String responseBody = sendRequest(request);
        return deserialize(responseBody, responseType);
    }

    private <T> T execute(HttpRequest request, TypeReference<T> responseType) {
        String responseBody = sendRequest(request);
        return deserialize(responseBody, responseType);
    }

    private String sendRequest(HttpRequest request) {
        try {
            HttpResponse<String> response = httpClient.send(
                    request, HttpResponse.BodyHandlers.ofString());
            return handleResponse(response);
        } catch (IOException e) {
            throw new VertebraConnectionException(
                    "Failed to connect to Vertebra API at " + baseUrl, e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new VertebraConnectionException("Request was interrupted", e);
        }
    }

    private <T> CompletableFuture<T> executeAsync(HttpRequest request, Class<T> responseType) {
        return httpClient.sendAsync(request, HttpResponse.BodyHandlers.ofString())
                .thenApply(this::handleResponse)
                .thenApply(body -> deserialize(body, responseType));
    }

    private <T> CompletableFuture<T> executeAsync(HttpRequest request, TypeReference<T> responseType) {
        return httpClient.sendAsync(request, HttpResponse.BodyHandlers.ofString())
                .thenApply(this::handleResponse)
                .thenApply(body -> deserialize(body, responseType));
    }

    private String handleResponse(HttpResponse<String> response) {
        int status = response.statusCode();
        String body = response.body();

        if (status >= 200 && status < 300) {
            return body;
        }

        // Attempt to parse the structured error response: {"error": {"code": ..., "message": ...}}
        try {
            ErrorResponse errorResponse = objectMapper.readValue(body, ErrorResponse.class);
            if (errorResponse.getError() != null) {
                throw new VertebraApiException(
                        status,
                        errorResponse.getError().getCode(),
                        errorResponse.getError().getMessage(),
                        errorResponse.getError().getDetails()
                );
            }
        } catch (VertebraApiException e) {
            throw e;
        } catch (Exception ignored) {
            // Failed to parse structured error, fall through
        }

        // Try simple error format: {"error": "message string"}
        try {
            @SuppressWarnings("unchecked")
            Map<String, Object> errorMap = objectMapper.readValue(body, Map.class);
            Object errorValue = errorMap.get("error");
            if (errorValue instanceof String) {
                throw new VertebraApiException(status, "UNKNOWN", (String) errorValue);
            }
        } catch (VertebraApiException e) {
            throw e;
        } catch (Exception ignored) {
            // Failed to parse, fall through
        }

        throw new VertebraApiException(status, "UNKNOWN", body != null ? body : "Unknown error");
    }

    private <T> T deserialize(String json, Class<T> type) {
        try {
            return objectMapper.readValue(json, type);
        } catch (IOException e) {
            throw new VertebraException("Failed to deserialize response", e);
        }
    }

    private <T> T deserialize(String json, TypeReference<T> type) {
        try {
            return objectMapper.readValue(json, type);
        } catch (IOException e) {
            throw new VertebraException("Failed to deserialize response", e);
        }
    }

    // -----------------------------------------------------------------------
    // Utility
    // -----------------------------------------------------------------------

    private static String enc(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }

    /**
     * Build a query string from key-value pairs. Null values are skipped.
     */
    private static String buildQuery(String... kvPairs) {
        StringJoiner joiner = new StringJoiner("&", "?", "");
        joiner.setEmptyValue("");
        for (int i = 0; i < kvPairs.length; i += 2) {
            String key = kvPairs[i];
            String value = (i + 1 < kvPairs.length) ? kvPairs[i + 1] : null;
            if (value != null) {
                joiner.add(enc(key) + "=" + enc(value));
            }
        }
        return joiner.toString();
    }
}
