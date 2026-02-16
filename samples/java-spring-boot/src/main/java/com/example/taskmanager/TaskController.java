package com.example.taskmanager;

import io.vertebra.client.VertebraClient;
import io.vertebra.exception.VertebraApiException;
import io.vertebra.exception.VertebraConnectionException;
import io.vertebra.model.*;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import java.util.concurrent.CompletableFuture;

/**
 * REST controller exposing Vertebra workflow operations as HTTP endpoints.
 *
 * <p>All endpoints are prefixed with {@code /tasks}.
 */
@RestController
@RequestMapping("/tasks")
public class TaskController {

    private static final Logger log = LoggerFactory.getLogger(TaskController.class);

    private final VertebraClient client;

    public TaskController(VertebraClient client) {
        this.client = client;
    }

    // ------------------------------------------------------------------
    // Workflow CRUD
    // ------------------------------------------------------------------

    /**
     * Create a workflow with a hardcoded WDL definition.
     *
     * <p>POST /tasks/workflows
     */
    @PostMapping("/workflows")
    public ResponseEntity<WorkflowResource> createWorkflow() {
        String wdlJson = """
            {
                "version": "1",
                "id": "task-notification",
                "name": "Task Notification Workflow",
                "trigger": {"type": "event", "event": "task.created"},
                "permissions": ["notifications:send"],
                "steps": [
                    {
                        "id": "notify-assignee",
                        "type": "api_call",
                        "api": "notifyUser",
                        "input": {
                            "to": "{{ trigger.data.assignee }}",
                            "message": "New task assigned: {{ trigger.data.title }}"
                        }
                    }
                ]
            }
            """;

        WorkflowResource workflow = client.createWorkflow(
                "Task Notification Workflow",
                "Notifies assignees when new tasks are created",
                wdlJson,
                "user-1"
        );
        log.info("Created workflow: {}", workflow.getId());
        return ResponseEntity.status(HttpStatus.CREATED).body(workflow);
    }

    /**
     * List all workflows.
     *
     * <p>GET /tasks/workflows?userId=...&limit=...&offset=...
     */
    @GetMapping("/workflows")
    public ResponseEntity<PaginatedList<WorkflowResource>> listWorkflows(
            @RequestParam(required = false) String userId,
            @RequestParam(required = false) Integer limit,
            @RequestParam(required = false) Integer offset) {
        PaginatedList<WorkflowResource> list = client.listWorkflows(userId, limit, offset);
        return ResponseEntity.ok(list);
    }

    /**
     * Get a single workflow by ID.
     *
     * <p>GET /tasks/workflows/{id}
     */
    @GetMapping("/workflows/{id}")
    public ResponseEntity<WorkflowResource> getWorkflow(@PathVariable String id) {
        WorkflowResource workflow = client.getWorkflow(id);
        return ResponseEntity.ok(workflow);
    }

    // ------------------------------------------------------------------
    // Execution
    // ------------------------------------------------------------------

    /**
     * Execute a workflow synchronously.
     *
     * <p>POST /tasks/workflows/{id}/execute
     */
    @PostMapping("/workflows/{id}/execute")
    public ResponseEntity<ExecutionResource> executeWorkflow(@PathVariable String id) {
        Map<String, Object> triggerData = Map.of(
                "title", "Review PR #42",
                "assignee", "alice",
                "creator", "bob",
                "priority", "high"
        );
        ExecutionResource execution = client.executeWorkflow(id, triggerData, "user-1");
        log.info("Execution started: {}", execution.getId());
        return ResponseEntity.ok(execution);
    }

    /**
     * Execute a workflow asynchronously using CompletableFuture.
     *
     * <p>POST /tasks/workflows/{id}/execute-async
     */
    @PostMapping("/workflows/{id}/execute-async")
    public CompletableFuture<ResponseEntity<ExecutionResource>> executeWorkflowAsync(
            @PathVariable String id) {
        Map<String, Object> triggerData = Map.of(
                "title", "Review PR #42 (async)",
                "assignee", "alice",
                "creator", "bob",
                "priority", "high"
        );
        return client.executeWorkflowAsync(id, triggerData, "user-1")
                .thenApply(execution -> {
                    log.info("Async execution started: {}", execution.getId());
                    return ResponseEntity.ok(execution);
                });
    }

    /**
     * Get execution details.
     *
     * <p>GET /tasks/executions/{id}
     */
    @GetMapping("/executions/{id}")
    public ResponseEntity<GetExecutionResponse> getExecution(@PathVariable String id) {
        GetExecutionResponse execution = client.getExecution(id);
        return ResponseEntity.ok(execution);
    }

    // ------------------------------------------------------------------
    // Permissions
    // ------------------------------------------------------------------

    /**
     * Grant a permission on a workflow.
     *
     * <p>POST /tasks/workflows/{id}/permissions/grant
     * <p>Request body: {@code {"userId": "...", "permission": "...", "grantedBy": "..."}}
     */
    @PostMapping("/workflows/{id}/permissions/grant")
    public ResponseEntity<Object> grantPermission(
            @PathVariable String id,
            @RequestBody Map<String, String> body) {
        String userId = body.get("userId");
        String permission = body.get("permission");
        String grantedBy = body.get("grantedBy");
        Object result = client.grantPermission(id, userId, permission, grantedBy);
        log.info("Permission '{}' granted to '{}' on workflow {}", permission, userId, id);
        return ResponseEntity.ok(result);
    }

    /**
     * List permissions for a workflow.
     *
     * <p>GET /tasks/workflows/{id}/permissions?userId=...
     */
    @GetMapping("/workflows/{id}/permissions")
    public ResponseEntity<ListPermissionsResponse> listPermissions(
            @PathVariable String id,
            @RequestParam(required = false) String userId) {
        ListPermissionsResponse perms = client.listPermissions(id, userId);
        return ResponseEntity.ok(perms);
    }

    // ------------------------------------------------------------------
    // Exception Handlers
    // ------------------------------------------------------------------

    @ExceptionHandler(VertebraApiException.class)
    public ResponseEntity<Map<String, Object>> handleApiException(VertebraApiException e) {
        log.error("Vertebra API error: [{}] {}: {}", e.getStatusCode(), e.getCode(), e.getMessage());
        return ResponseEntity
                .status(e.getStatusCode())
                .body(Map.of(
                        "error", Map.of(
                                "code", e.getCode(),
                                "message", e.getMessage(),
                                "statusCode", e.getStatusCode()
                        )
                ));
    }

    @ExceptionHandler(VertebraConnectionException.class)
    public ResponseEntity<Map<String, Object>> handleConnectionException(VertebraConnectionException e) {
        log.error("Vertebra connection error: {}", e.getMessage());
        return ResponseEntity
                .status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(Map.of(
                        "error", Map.of(
                                "code", "CONNECTION_ERROR",
                                "message", "Unable to connect to Vertebra server: " + e.getMessage()
                        )
                ));
    }
}
