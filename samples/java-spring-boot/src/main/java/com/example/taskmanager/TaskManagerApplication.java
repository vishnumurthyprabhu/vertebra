package com.example.taskmanager;

import io.vertebra.client.VertebraClient;
import io.vertebra.exception.VertebraApiException;
import io.vertebra.exception.VertebraConnectionException;
import io.vertebra.model.*;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;

import java.util.Map;
import java.util.concurrent.CompletableFuture;

/**
 * Vertebra Java Spring Boot Sample -- Task Manager.
 *
 * <p>Demonstrates the full Vertebra workflow lifecycle using the Java SDK
 * with Spring Boot auto-configuration.
 */
@SpringBootApplication
public class TaskManagerApplication {

    private static final Logger log = LoggerFactory.getLogger(TaskManagerApplication.class);

    public static void main(String[] args) {
        SpringApplication.run(TaskManagerApplication.class, args);
    }

    @Bean
    CommandLineRunner tutorialDemo(VertebraClient client) {
        return args -> {
            log.info("=== Vertebra Java Spring Boot Sample ===");
            log.info("Connected to: {}", client.getBaseUrl());
            System.out.println();

            String workflowId = null;

            try {
                // ----------------------------------------------------------
                // Step 1: Health Check
                // ----------------------------------------------------------
                printStep(1, "Health Check");
                HealthCheckResponse health = client.healthCheck();
                log.info("Server status : {}", health.getStatus());
                log.info("Timestamp     : {}", health.getTimestamp());
                System.out.println();

                // ----------------------------------------------------------
                // Step 2: Create a Workflow
                // ----------------------------------------------------------
                printStep(2, "Create Workflow");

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
                workflowId = workflow.getId();
                log.info("Created workflow: {} (id={})", workflow.getName(), workflowId);
                log.info("Status         : {}", workflow.getStatus());
                System.out.println();

                // ----------------------------------------------------------
                // Step 3: Get Workflow
                // ----------------------------------------------------------
                printStep(3, "Get Workflow");
                WorkflowResource fetched = client.getWorkflow(workflowId);
                log.info("Fetched: {} (status={})", fetched.getName(), fetched.getStatus());
                System.out.println();

                // ----------------------------------------------------------
                // Step 4: Update Workflow -- activate it
                // ----------------------------------------------------------
                printStep(4, "Update Workflow (activate)");
                WorkflowResource updated = client.updateWorkflow(
                        workflowId, null, null, null, WorkflowStatus.ACTIVE);
                log.info("Updated status : {}", updated.getStatus());
                System.out.println();

                // ----------------------------------------------------------
                // Step 5: List Workflows
                // ----------------------------------------------------------
                printStep(5, "List Workflows");
                PaginatedList<WorkflowResource> list = client.listWorkflows("user-1", null, null);
                log.info("Total workflows: {}", list.getTotal());
                for (WorkflowResource wf : list.getData()) {
                    log.info("  - {} (id={}, status={})", wf.getName(), wf.getId(), wf.getStatus());
                }
                System.out.println();

                // ----------------------------------------------------------
                // Step 6: Grant Permission
                // ----------------------------------------------------------
                printStep(6, "Grant Permission");
                Object grantResult = client.grantPermission(
                        workflowId, "alice", "execute", "user-1");
                log.info("Permission granted: {}", grantResult);
                System.out.println();

                // ----------------------------------------------------------
                // Step 7: List Permissions
                // ----------------------------------------------------------
                printStep(7, "List Permissions");
                ListPermissionsResponse perms = client.listPermissions(workflowId, "alice");
                log.info("Permissions for alice on workflow {}:", workflowId);
                for (Object perm : perms.getData()) {
                    log.info("  - {}", perm);
                }
                System.out.println();

                // ----------------------------------------------------------
                // Step 8: Execute Workflow
                // ----------------------------------------------------------
                printStep(8, "Execute Workflow");
                Map<String, Object> triggerData = Map.of(
                        "title", "Review PR #42",
                        "assignee", "alice",
                        "creator", "bob",
                        "priority", "high"
                );
                ExecutionResource execution = client.executeWorkflow(
                        workflowId, triggerData, "user-1");
                String executionId = execution.getId();
                log.info("Execution started: id={}, status={}", executionId, execution.getStatus());
                System.out.println();

                // ----------------------------------------------------------
                // Step 9: Get Execution Details
                // ----------------------------------------------------------
                printStep(9, "Get Execution Details");
                GetExecutionResponse execDetail = client.getExecution(executionId);
                log.info("Execution status: {}", execDetail.getStatus());
                if (execDetail.getEvents() != null) {
                    log.info("Events ({}):", execDetail.getEvents().size());
                    for (ExecutionEventResource event : execDetail.getEvents()) {
                        log.info("  - [{}] type={}", event.getTimestamp(), event.getType());
                    }
                }
                System.out.println();

                // ----------------------------------------------------------
                // Step 10: List Workflow Executions
                // ----------------------------------------------------------
                printStep(10, "List Workflow Executions");
                WorkflowExecutionsList execList = client.listWorkflowExecutions(workflowId);
                log.info("Total executions: {}", execList.getTotal());
                for (ExecutionResource exec : execList.getData()) {
                    log.info("  - id={}, status={}", exec.getId(), exec.getStatus());
                }
                System.out.println();

                // ----------------------------------------------------------
                // Step 11: Async Execution Example
                // ----------------------------------------------------------
                printStep(11, "Async Execution (CompletableFuture)");
                CompletableFuture<ExecutionResource> asyncExec = client.executeWorkflowAsync(
                        workflowId, Map.of(
                                "title", "Deploy v2.0",
                                "assignee", "alice",
                                "creator", "bob",
                                "priority", "critical"
                        ), "user-1"
                );
                ExecutionResource asyncResult = asyncExec.join();
                log.info("Async execution: id={}, status={}", asyncResult.getId(), asyncResult.getStatus());
                System.out.println();

                // ----------------------------------------------------------
                // Step 12: Error Handling
                // ----------------------------------------------------------
                printStep(12, "Error Handling");
                try {
                    client.getWorkflow("nonexistent-workflow-id");
                    log.warn("Expected an error but got none");
                } catch (VertebraApiException e) {
                    log.info("Caught expected API error:");
                    log.info("  Status code : {}", e.getStatusCode());
                    log.info("  Error code  : {}", e.getCode());
                    log.info("  Message     : {}", e.getMessage());
                }
                System.out.println();

                // ----------------------------------------------------------
                // Step 13: Revoke Permission
                // ----------------------------------------------------------
                printStep(13, "Revoke Permission");
                RevokePermissionResponse revoke = client.revokePermission(
                        workflowId, "alice", "execute");
                log.info("Permission revoked: {}", revoke.isRevoked());
                System.out.println();

                // ----------------------------------------------------------
                // Step 14: Cleanup -- Delete Workflow
                // ----------------------------------------------------------
                printStep(14, "Cleanup (delete workflow)");
                DeleteWorkflowResponse deleteResp = client.deleteWorkflow(workflowId);
                log.info("Workflow deleted: {}", deleteResp.isDeleted());
                workflowId = null;
                System.out.println();

                log.info("=== Tutorial complete! ===");
                log.info("The REST endpoints are also available for manual testing:");
                log.info("  POST   http://localhost:8080/tasks/workflows");
                log.info("  GET    http://localhost:8080/tasks/workflows");
                log.info("  GET    http://localhost:8080/tasks/workflows/{id}");
                log.info("  POST   http://localhost:8080/tasks/workflows/{id}/execute");
                log.info("  GET    http://localhost:8080/tasks/executions/{id}");
                log.info("  POST   http://localhost:8080/tasks/workflows/{id}/permissions/grant");
                log.info("  GET    http://localhost:8080/tasks/workflows/{id}/permissions");

            } catch (VertebraConnectionException e) {
                log.error("Connection error: {}", e.getMessage());
                log.error("Is the Vertebra server running at {}?", client.getBaseUrl());
            } catch (VertebraApiException e) {
                log.error("API error [{}] {}: {}", e.getStatusCode(), e.getCode(), e.getMessage());
            } catch (Exception e) {
                log.error("Unexpected error: {}", e.getMessage(), e);
            } finally {
                // Cleanup on failure: delete the workflow if it was created
                if (workflowId != null) {
                    try {
                        log.info("Cleaning up workflow {}...", workflowId);
                        client.deleteWorkflow(workflowId);
                        log.info("Cleanup complete.");
                    } catch (Exception e) {
                        log.warn("Cleanup failed: {}", e.getMessage());
                    }
                }
            }
        };
    }

    private static void printStep(int number, String title) {
        System.out.printf("--- Step %d: %s ---%n", number, title);
    }
}
