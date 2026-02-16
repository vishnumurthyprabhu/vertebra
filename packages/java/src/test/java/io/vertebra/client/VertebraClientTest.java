package io.vertebra.client;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.vertebra.exception.VertebraApiException;
import io.vertebra.exception.VertebraConnectionException;
import io.vertebra.exception.VertebraException;
import io.vertebra.model.*;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Unit tests for the Vertebra Java SDK.
 *
 * <p>These tests validate client construction, model serialization,
 * and the exception hierarchy without requiring a running server.
 */
class VertebraClientTest {

    // -----------------------------------------------------------------------
    // Client construction
    // -----------------------------------------------------------------------

    @Nested
    @DisplayName("Client construction")
    class ClientConstruction {

        @Test
        @DisplayName("should create client with valid baseUrl and apiKey")
        void shouldCreateClientWithValidParams() {
            VertebraClient client = new VertebraClient("http://localhost:3000", "vbr_test_key");
            assertNotNull(client);
            assertEquals("http://localhost:3000", client.getBaseUrl());
        }

        @Test
        @DisplayName("should strip trailing slashes from baseUrl")
        void shouldStripTrailingSlashes() {
            VertebraClient client = new VertebraClient("http://localhost:3000///", "vbr_test_key");
            assertEquals("http://localhost:3000", client.getBaseUrl());
        }

        @Test
        @DisplayName("should throw on null baseUrl")
        void shouldThrowOnNullBaseUrl() {
            assertThrows(NullPointerException.class, () ->
                    new VertebraClient(null, "vbr_test_key"));
        }

        @Test
        @DisplayName("should throw on null apiKey")
        void shouldThrowOnNullApiKey() {
            assertThrows(NullPointerException.class, () ->
                    new VertebraClient("http://localhost:3000", null));
        }

        @Test
        @DisplayName("should expose ObjectMapper for custom configuration")
        void shouldExposeObjectMapper() {
            VertebraClient client = new VertebraClient("http://localhost:3000", "vbr_key");
            assertNotNull(client.getObjectMapper());
        }
    }

    // -----------------------------------------------------------------------
    // Type serialization with Jackson
    // -----------------------------------------------------------------------

    @Nested
    @DisplayName("Type serialization")
    class TypeSerialization {

        private final ObjectMapper mapper = new ObjectMapper();

        @Test
        @DisplayName("should serialize and deserialize WorkflowResource")
        void shouldSerializeWorkflowResource() throws Exception {
            String json = """
                    {
                        "id": "wf-1",
                        "userId": "user-1",
                        "name": "Test Workflow",
                        "description": "A test",
                        "definition": "{}",
                        "status": "draft",
                        "createdAt": "2024-01-01T00:00:00Z",
                        "updatedAt": "2024-01-01T00:00:00Z"
                    }
                    """;

            WorkflowResource wf = mapper.readValue(json, WorkflowResource.class);
            assertEquals("wf-1", wf.getId());
            assertEquals("user-1", wf.getUserId());
            assertEquals("Test Workflow", wf.getName());
            assertEquals("A test", wf.getDescription());
            assertEquals("{}", wf.getDefinition());
            assertEquals(WorkflowStatus.DRAFT, wf.getStatus());
            assertEquals("2024-01-01T00:00:00Z", wf.getCreatedAt());

            // Round-trip
            String serialized = mapper.writeValueAsString(wf);
            assertTrue(serialized.contains("\"status\":\"draft\""));
            assertTrue(serialized.contains("\"name\":\"Test Workflow\""));
        }

        @Test
        @DisplayName("should deserialize all WorkflowStatus values")
        void shouldDeserializeAllWorkflowStatuses() throws Exception {
            for (String status : List.of("draft", "active", "paused", "archived")) {
                String json = String.format(
                        "{\"id\":\"wf-1\",\"userId\":\"u\",\"name\":\"n\","
                        + "\"description\":\"\",\"definition\":\"{}\","
                        + "\"status\":\"%s\",\"createdAt\":\"t\",\"updatedAt\":\"t\"}", status);
                WorkflowResource wf = mapper.readValue(json, WorkflowResource.class);
                assertEquals(status, wf.getStatus().getValue());
            }
        }

        @Test
        @DisplayName("should serialize and deserialize ExecutionResource")
        void shouldSerializeExecutionResource() throws Exception {
            String json = """
                    {
                        "id": "exec-1",
                        "workflowId": "wf-1",
                        "status": "running",
                        "input": "{\\"key\\":\\"value\\"}",
                        "output": null,
                        "startedAt": "2024-01-01T00:00:00Z",
                        "createdAt": "2024-01-01T00:00:00Z",
                        "updatedAt": "2024-01-01T00:00:00Z"
                    }
                    """;

            ExecutionResource exec = mapper.readValue(json, ExecutionResource.class);
            assertEquals("exec-1", exec.getId());
            assertEquals("wf-1", exec.getWorkflowId());
            assertEquals("running", exec.getStatus());
            assertNotNull(exec.getInput());
            assertEquals("{\"key\":\"value\"}", exec.getInput());
            assertNull(exec.getOutput());
            assertNull(exec.getCompletedAt());
        }

        @Test
        @DisplayName("should deserialize IntegrationInfo")
        void shouldDeserializeIntegrationInfo() throws Exception {
            String json = """
                    {
                        "name": "slack",
                        "displayName": "Slack",
                        "description": "Slack integration",
                        "authType": "oauth2",
                        "scopes": ["chat:write", "channels:read"],
                        "connected": true
                    }
                    """;

            IntegrationInfo info = mapper.readValue(json, IntegrationInfo.class);
            assertEquals("slack", info.getName());
            assertEquals("Slack", info.getDisplayName());
            assertEquals("oauth2", info.getAuthType());
            assertEquals(2, info.getScopes().size());
            assertTrue(info.isConnected());
        }

        @Test
        @DisplayName("should deserialize ErrorResponse")
        void shouldDeserializeErrorResponse() throws Exception {
            String json = """
                    {
                        "error": {
                            "code": "NOT_FOUND",
                            "message": "Workflow not found: wf-123",
                            "details": [{"field": "id"}]
                        }
                    }
                    """;

            ErrorResponse resp = mapper.readValue(json, ErrorResponse.class);
            assertNotNull(resp.getError());
            assertEquals("NOT_FOUND", resp.getError().getCode());
            assertEquals("Workflow not found: wf-123", resp.getError().getMessage());
            assertNotNull(resp.getError().getDetails());
        }

        @Test
        @DisplayName("should deserialize DeleteWorkflowResponse")
        void shouldDeserializeDeleteResponse() throws Exception {
            String json = """
                    {"deleted": true, "id": "wf-1"}
                    """;

            DeleteWorkflowResponse resp = mapper.readValue(json, DeleteWorkflowResponse.class);
            assertTrue(resp.isDeleted());
            assertEquals("wf-1", resp.getId());
        }

        @Test
        @DisplayName("should deserialize GenerateWorkflowResponse")
        void shouldDeserializeGenerateResponse() throws Exception {
            String json = """
                    {
                        "sessionId": "sess-1",
                        "description": {"steps": []},
                        "state": "generated"
                    }
                    """;

            GenerateWorkflowResponse resp = mapper.readValue(json, GenerateWorkflowResponse.class);
            assertEquals("sess-1", resp.getSessionId());
            assertNotNull(resp.getDescription());
            assertNotNull(resp.getState());
        }

        @Test
        @DisplayName("should deserialize AcceptDescriptionResponse with validation")
        void shouldDeserializeAcceptResponse() throws Exception {
            String json = """
                    {
                        "sessionId": "sess-1",
                        "wdl": {"steps": []},
                        "description": {},
                        "state": "accepted",
                        "validation": {
                            "valid": true,
                            "stage": "complete"
                        }
                    }
                    """;

            AcceptDescriptionResponse resp = mapper.readValue(json, AcceptDescriptionResponse.class);
            assertEquals("sess-1", resp.getSessionId());
            assertNotNull(resp.getValidation());
            assertTrue(resp.getValidation().isValid());
            assertEquals("complete", resp.getValidation().getStage());
        }

        @Test
        @DisplayName("should deserialize GetExecutionResponse with events")
        void shouldDeserializeGetExecutionResponse() throws Exception {
            String json = """
                    {
                        "id": "exec-1",
                        "workflowId": "wf-1",
                        "status": "completed",
                        "triggerData": {},
                        "startedAt": "2024-01-01T00:00:00Z",
                        "events": [
                            {"id": "evt-1", "executionId": "exec-1", "type": "step.start", "timestamp": "2024-01-01T00:00:01Z"}
                        ]
                    }
                    """;

            GetExecutionResponse resp = mapper.readValue(json, GetExecutionResponse.class);
            assertEquals("exec-1", resp.getId());
            assertNotNull(resp.getEvents());
            assertEquals(1, resp.getEvents().size());
            assertEquals("step.start", resp.getEvents().get(0).getType());
        }

        @Test
        @DisplayName("should deserialize HealthCheckResponse")
        void shouldDeserializeHealthCheck() throws Exception {
            String json = """
                    {"status": "ok", "timestamp": "2024-01-01T00:00:00Z"}
                    """;

            HealthCheckResponse resp = mapper.readValue(json, HealthCheckResponse.class);
            assertEquals("ok", resp.getStatus());
            assertEquals("2024-01-01T00:00:00Z", resp.getTimestamp());
        }

        @Test
        @DisplayName("should deserialize OAuthInitiateResponse")
        void shouldDeserializeOAuthInitiate() throws Exception {
            String json = """
                    {"authorizationUrl": "https://example.com/oauth", "state": "abc123"}
                    """;

            OAuthInitiateResponse resp = mapper.readValue(json, OAuthInitiateResponse.class);
            assertEquals("https://example.com/oauth", resp.getAuthorizationUrl());
            assertEquals("abc123", resp.getState());
        }

        @Test
        @DisplayName("should deserialize RevokePermissionResponse")
        void shouldDeserializeRevokePermission() throws Exception {
            String json = """
                    {"revoked": true, "userId": "u-1", "workflowId": "wf-1", "permission": "execute"}
                    """;

            RevokePermissionResponse resp = mapper.readValue(json, RevokePermissionResponse.class);
            assertTrue(resp.isRevoked());
            assertEquals("u-1", resp.getUserId());
            assertEquals("execute", resp.getPermission());
        }

        @Test
        @DisplayName("should ignore unknown properties during deserialization")
        void shouldIgnoreUnknownProperties() throws Exception {
            String json = """
                    {"id": "wf-1", "userId": "u", "name": "n", "description": "",
                     "definition": "{}", "status": "draft", "createdAt": "t",
                     "updatedAt": "t", "unknownField": "should be ignored"}
                    """;

            WorkflowResource wf = mapper.readValue(json, WorkflowResource.class);
            assertEquals("wf-1", wf.getId());
        }
    }

    // -----------------------------------------------------------------------
    // Exception hierarchy
    // -----------------------------------------------------------------------

    @Nested
    @DisplayName("Exception hierarchy")
    class ExceptionHierarchy {

        @Test
        @DisplayName("VertebraException should be a RuntimeException")
        void vertebraExceptionIsRuntime() {
            VertebraException ex = new VertebraException("test");
            assertInstanceOf(RuntimeException.class, ex);
            assertEquals("test", ex.getMessage());
        }

        @Test
        @DisplayName("VertebraException should support cause chaining")
        void vertebraExceptionSupportsCause() {
            IOException cause = new IOException("network error");
            VertebraException ex = new VertebraException("connection failed", cause);
            assertSame(cause, ex.getCause());
        }

        @Test
        @DisplayName("VertebraApiException should extend VertebraException")
        void apiExceptionExtendsBase() {
            VertebraApiException ex = new VertebraApiException(404, "NOT_FOUND", "Workflow not found");
            assertInstanceOf(VertebraException.class, ex);
        }

        @Test
        @DisplayName("VertebraApiException should carry status code, code, and details")
        void apiExceptionCarriesDetails() {
            var details = Map.of("field", "id");
            VertebraApiException ex = new VertebraApiException(
                    400, "VALIDATION_ERROR", "Invalid request", details);

            assertEquals(400, ex.getStatusCode());
            assertEquals("VALIDATION_ERROR", ex.getCode());
            assertEquals(details, ex.getDetails());
            assertTrue(ex.getMessage().contains("400"));
            assertTrue(ex.getMessage().contains("VALIDATION_ERROR"));
            assertTrue(ex.getMessage().contains("Invalid request"));
        }

        @Test
        @DisplayName("VertebraApiException without details should have null details")
        void apiExceptionWithoutDetails() {
            VertebraApiException ex = new VertebraApiException(500, "INTERNAL", "Server error");
            assertNull(ex.getDetails());
        }

        @Test
        @DisplayName("VertebraConnectionException should extend VertebraException")
        void connectionExceptionExtendsBase() {
            VertebraConnectionException ex = new VertebraConnectionException("timeout");
            assertInstanceOf(VertebraException.class, ex);
            assertEquals("timeout", ex.getMessage());
        }

        @Test
        @DisplayName("VertebraConnectionException should support cause chaining")
        void connectionExceptionSupportsCause() {
            IOException cause = new IOException("refused");
            VertebraConnectionException ex = new VertebraConnectionException("failed", cause);
            assertSame(cause, ex.getCause());
        }

        @Test
        @DisplayName("all exceptions should be catchable as VertebraException")
        void allExceptionsAreCatchable() {
            // This test ensures the hierarchy works for catch blocks
            VertebraException[] exceptions = {
                    new VertebraException("base"),
                    new VertebraApiException(404, "NOT_FOUND", "not found"),
                    new VertebraConnectionException("connection lost"),
            };

            for (VertebraException ex : exceptions) {
                assertInstanceOf(VertebraException.class, ex);
                assertInstanceOf(RuntimeException.class, ex);
            }
        }
    }

    // -----------------------------------------------------------------------
    // WorkflowStatus enum
    // -----------------------------------------------------------------------

    @Nested
    @DisplayName("WorkflowStatus enum")
    class WorkflowStatusTest {

        @Test
        @DisplayName("should have all four status values")
        void shouldHaveAllStatuses() {
            assertEquals(4, WorkflowStatus.values().length);
            assertEquals("draft", WorkflowStatus.DRAFT.getValue());
            assertEquals("active", WorkflowStatus.ACTIVE.getValue());
            assertEquals("paused", WorkflowStatus.PAUSED.getValue());
            assertEquals("archived", WorkflowStatus.ARCHIVED.getValue());
        }

        @Test
        @DisplayName("should convert from string value")
        void shouldConvertFromValue() {
            assertEquals(WorkflowStatus.DRAFT, WorkflowStatus.fromValue("draft"));
            assertEquals(WorkflowStatus.ACTIVE, WorkflowStatus.fromValue("active"));
        }

        @Test
        @DisplayName("should throw on unknown status value")
        void shouldThrowOnUnknown() {
            assertThrows(IllegalArgumentException.class,
                    () -> WorkflowStatus.fromValue("invalid"));
        }
    }
}
