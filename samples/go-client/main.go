// Vertebra Go Client Sample -- Task Manager
//
// This tutorial walks through every major feature of the Vertebra Go SDK:
//  1. Connect & Health Check
//  2. Create a Workflow (WDL)
//  3. Workflow Lifecycle (update status, list)
//  4. Grant Permissions (grant, list, revoke)
//  5. Execute a Workflow (execute, get execution, list executions)
//  6. Error Handling (match on *vertebra.APIError)
//  7. Cleanup (delete workflow)
//
// Prerequisites:
//   - The JavaScript Express server running at VERTEBRA_URL
//   - `go run .` from this directory
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"

	vertebra "github.com/vertebra-dev/vertebra-go"
)

func ptr(s string) *string { return &s }

func main() {
	baseURL := os.Getenv("VERTEBRA_URL")
	if baseURL == "" {
		baseURL = "http://localhost:3000/api"
	}
	apiKey := os.Getenv("VERTEBRA_API_KEY")

	fmt.Println("Vertebra Go Client Sample -- Task Manager")
	fmt.Println("==========================================")
	fmt.Printf("Server : %s\n", baseURL)
	if apiKey != "" {
		display := apiKey
		if len(display) > 8 {
			display = display[:8] + "..."
		}
		fmt.Printf("API Key: %s\n", display)
	} else {
		fmt.Println("API Key: (none)")
	}

	client := vertebra.NewClient(baseURL, apiKey)

	// ===================================================================
	// Step 1: Connect & Health Check
	// ===================================================================
	fmt.Println("\n=== Step 1: Connect & Health Check ===\n")

	health, err := client.HealthCheck()
	if err != nil {
		fmt.Printf("FAIL: Health check failed: %v\n", err)
		os.Exit(1)
	}
	fmt.Printf("Status   : %s\n", health.Status)
	fmt.Printf("Timestamp: %s\n", health.Timestamp)

	// ===================================================================
	// Step 2: Create a Workflow
	// ===================================================================
	fmt.Println("\n=== Step 2: Create Workflow ===\n")

	definition := json.RawMessage(`{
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
	}`)

	workflow, err := client.CreateWorkflow(&vertebra.CreateWorkflowRequest{
		Name:        "Task Notification Workflow",
		Description: ptr("Notify assignees when tasks are created"),
		Definition:  definition,
		UserID:      "user-1",
	})
	if err != nil {
		fmt.Printf("FAIL: Create workflow failed: %v\n", err)
		os.Exit(1)
	}

	workflowID := workflow.ID
	fmt.Printf("Created workflow:\n")
	fmt.Printf("  ID         : %s\n", workflow.ID)
	fmt.Printf("  Name       : %s\n", workflow.Name)
	fmt.Printf("  Status     : %s\n", workflow.Status)
	fmt.Printf("  Created At : %s\n", workflow.CreatedAt)

	// ===================================================================
	// Step 3: Workflow Lifecycle
	// ===================================================================
	fmt.Println("\n=== Step 3: Workflow Lifecycle ===\n")

	// Activate the workflow
	updated, err := client.UpdateWorkflow(workflowID, &vertebra.UpdateWorkflowRequest{
		Status: ptr("active"),
	})
	if err != nil {
		fmt.Printf("FAIL: Update workflow failed: %v\n", err)
		os.Exit(1)
	}
	fmt.Printf("Updated status: %s\n", updated.Status)

	// List workflows for user-1
	list, err := client.ListWorkflows(&vertebra.ListWorkflowsQuery{
		UserID: ptr("user-1"),
	})
	if err != nil {
		fmt.Printf("FAIL: List workflows failed: %v\n", err)
		os.Exit(1)
	}
	fmt.Printf("User 'user-1' has %d workflow(s) (total: %d)\n", len(list.Data), list.Total)
	for _, wf := range list.Data {
		fmt.Printf("  - %s (%s): %s\n", wf.Name, wf.ID, wf.Status)
	}

	// ===================================================================
	// Step 4: Grant Permissions
	// ===================================================================
	fmt.Println("\n=== Step 4: Grant Permissions ===\n")

	grantResult, err := client.GrantPermission(workflowID, &vertebra.GrantPermissionRequest{
		UserID:     "alice",
		Permission: "execute",
		GrantedBy:  "user-1",
	})
	if err != nil {
		fmt.Printf("FAIL: Grant permission failed: %v\n", err)
		os.Exit(1)
	}
	fmt.Printf("Granted permission: %s\n", string(grantResult))

	// List permissions for alice
	permissions, err := client.ListPermissions(workflowID, ptr("alice"))
	if err != nil {
		fmt.Printf("FAIL: List permissions failed: %v\n", err)
		os.Exit(1)
	}
	fmt.Printf("Permissions for 'alice' on workflow %s: %d permission(s)\n",
		permissions.WorkflowID, len(permissions.Data))
	for _, perm := range permissions.Data {
		fmt.Printf("  - %s\n", string(perm))
	}

	// Revoke the permission
	revoked, err := client.RevokePermission(workflowID, &vertebra.RevokePermissionRequest{
		UserID:     "alice",
		Permission: "execute",
	})
	if err != nil {
		fmt.Printf("FAIL: Revoke permission failed: %v\n", err)
		os.Exit(1)
	}
	fmt.Printf("Revoked: %v (user: %s)\n", revoked.Revoked, revoked.UserID)

	// ===================================================================
	// Step 5: Execute Workflow
	// ===================================================================
	fmt.Println("\n=== Step 5: Execute Workflow ===\n")

	triggerData := json.RawMessage(`{
		"title": "Review PR #42",
		"assignee": "alice",
		"creator": "bob",
		"priority": "high"
	}`)

	execution, err := client.ExecuteWorkflow(workflowID, &vertebra.ExecuteWorkflowRequest{
		TriggerData: triggerData,
	})
	if err != nil {
		fmt.Printf("FAIL: Execute workflow failed: %v\n", err)
		os.Exit(1)
	}
	executionID := execution.ID
	fmt.Printf("Execution started:\n")
	fmt.Printf("  ID     : %s\n", execution.ID)
	fmt.Printf("  Status : %s\n", execution.Status)

	// Get execution details
	execDetail, err := client.GetExecution(executionID)
	if err != nil {
		fmt.Printf("FAIL: Get execution failed: %v\n", err)
		os.Exit(1)
	}
	fmt.Printf("Execution detail:\n")
	fmt.Printf("  Status : %s\n", execDetail.Status)
	fmt.Printf("  Events : %d event(s)\n", len(execDetail.Events))
	for _, event := range execDetail.Events {
		fmt.Printf("    - [%s] %s\n", event.Type, event.Timestamp)
	}

	// List executions for this workflow
	execList, err := client.ListWorkflowExecutions(workflowID, nil, nil)
	if err != nil {
		fmt.Printf("FAIL: List workflow executions failed: %v\n", err)
		os.Exit(1)
	}
	fmt.Printf("Workflow %s has %d execution(s) (total: %d)\n",
		workflowID, len(execList.Data), execList.Total)

	// ===================================================================
	// Step 6: Error Handling
	// ===================================================================
	fmt.Println("\n=== Step 6: Error Handling ===\n")

	_, err = client.GetWorkflow("nonexistent-workflow-id")
	if err != nil {
		var apiErr *vertebra.APIError
		if errors.As(err, &apiErr) {
			fmt.Printf("Caught expected API error:\n")
			fmt.Printf("  Status : %d\n", apiErr.StatusCode)
			fmt.Printf("  Code   : %s\n", apiErr.Code)
			fmt.Printf("  Message: %s\n", apiErr.Message)
		} else {
			fmt.Printf("Unexpected error type: %v\n", err)
		}
	} else {
		fmt.Println("Unexpectedly found workflow!")
	}

	// ===================================================================
	// Step 7: Cleanup
	// ===================================================================
	fmt.Println("\n=== Step 7: Cleanup ===\n")

	deleted, err := client.DeleteWorkflow(workflowID)
	if err != nil {
		fmt.Printf("FAIL: Delete workflow failed: %v\n", err)
		os.Exit(1)
	}
	fmt.Printf("Deleted workflow %s: %v\n", deleted.ID, deleted.Deleted)

	fmt.Println("\nAll steps completed successfully!")
}
