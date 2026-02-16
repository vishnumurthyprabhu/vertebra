//! Vertebra Rust Client Sample -- Task Manager
//!
//! This tutorial walks through every major feature of the Vertebra Rust SDK:
//!   1. Connect & Health Check
//!   2. Create a Workflow (WDL)
//!   3. Workflow Lifecycle (update status, list)
//!   4. Grant Permissions (grant, list, revoke)
//!   5. Execute a Workflow (execute, get execution, list executions)
//!   6. Error Handling (match on VertebraError::Api)
//!   7. Cleanup (delete workflow)
//!
//! Prerequisites:
//!   - The JavaScript Express server running at VERTEBRA_URL
//!   - `cargo run` from this directory

use vertebra_rs::{
    CreateWorkflowRequest, ExecuteWorkflowRequest, GrantPermissionRequest, ListWorkflowsQuery,
    RevokePermissionRequest, UpdateWorkflowRequest, VertebraClient, VertebraError, WorkflowStatus,
};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    // -----------------------------------------------------------------------
    // Configuration
    // -----------------------------------------------------------------------
    let base_url =
        std::env::var("VERTEBRA_URL").unwrap_or_else(|_| "http://localhost:3000/api".to_string());
    let api_key = std::env::var("VERTEBRA_API_KEY").ok();

    println!("Vertebra Rust Client Sample -- Task Manager");
    println!("============================================");
    println!("Server : {}", base_url);
    println!(
        "API Key: {}",
        api_key
            .as_deref()
            .map(|k| format!("{}...", &k[..8.min(k.len())]))
            .unwrap_or_else(|| "(none)".into())
    );

    let client = VertebraClient::new(&base_url, api_key);

    // =======================================================================
    // Step 1: Connect & Health Check
    // =======================================================================
    println!("\n=== Step 1: Connect & Health Check ===\n");

    let health = client.health_check().await?;
    println!("Status   : {}", health.status);
    println!("Timestamp: {}", health.timestamp);

    // =======================================================================
    // Step 2: Create a Workflow
    // =======================================================================
    println!("\n=== Step 2: Create Workflow ===\n");

    let definition = serde_json::json!({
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
    });

    let workflow = client
        .create_workflow(&CreateWorkflowRequest {
            name: "Task Notification Workflow".into(),
            description: Some("Notify assignees when tasks are created".into()),
            definition,
            user_id: "user-1".into(),
        })
        .await?;

    let workflow_id = workflow.id.clone();
    println!("Created workflow:");
    println!("  ID         : {}", workflow.id);
    println!("  Name       : {}", workflow.name);
    println!("  Status     : {:?}", workflow.status);
    println!("  Created At : {}", workflow.created_at);

    // =======================================================================
    // Step 3: Workflow Lifecycle
    // =======================================================================
    println!("\n=== Step 3: Workflow Lifecycle ===\n");

    // Activate the workflow
    let updated = client
        .update_workflow(
            &workflow_id,
            &UpdateWorkflowRequest {
                status: Some(WorkflowStatus::Active),
                ..Default::default()
            },
        )
        .await?;
    println!("Updated status: {:?}", updated.status);

    // List workflows for user-1
    let list = client
        .list_workflows(Some(&ListWorkflowsQuery {
            user_id: Some("user-1".into()),
            ..Default::default()
        }))
        .await?;
    println!(
        "User 'user-1' has {} workflow(s) (total: {})",
        list.data.len(),
        list.total
    );
    for wf in &list.data {
        println!("  - {} ({}): {:?}", wf.name, wf.id, wf.status);
    }

    // =======================================================================
    // Step 4: Grant Permissions
    // =======================================================================
    println!("\n=== Step 4: Grant Permissions ===\n");

    // Grant execute permission to alice
    let grant_result = client
        .grant_permission(
            &workflow_id,
            &GrantPermissionRequest {
                user_id: "alice".into(),
                permission: "execute".into(),
                granted_by: "user-1".into(),
            },
        )
        .await?;
    println!("Granted permission: {}", grant_result);

    // List permissions for alice on this workflow
    let permissions = client.list_permissions(&workflow_id, Some("alice")).await?;
    println!(
        "Permissions for 'alice' on workflow {}: {} permission(s)",
        permissions.workflow_id,
        permissions.data.len()
    );
    for perm in &permissions.data {
        println!("  - {}", perm);
    }

    // Revoke the permission
    let revoked = client
        .revoke_permission(
            &workflow_id,
            &RevokePermissionRequest {
                user_id: "alice".into(),
                permission: "execute".into(),
            },
        )
        .await?;
    println!("Revoked: {} (user: {})", revoked.revoked, revoked.user_id);

    // =======================================================================
    // Step 5: Execute Workflow
    // =======================================================================
    println!("\n=== Step 5: Execute Workflow ===\n");

    let trigger_data = serde_json::json!({
        "title": "Review PR #42",
        "assignee": "alice",
        "creator": "bob",
        "priority": "high"
    });

    let execution = client
        .execute_workflow(
            &workflow_id,
            &ExecuteWorkflowRequest {
                trigger_data: Some(trigger_data),
                user_id: None,
            },
        )
        .await?;
    let execution_id = execution.id.clone();
    println!("Execution started:");
    println!("  ID     : {}", execution.id);
    println!("  Status : {}", execution.status);

    // Get execution details
    let exec_detail = client.get_execution(&execution_id).await?;
    println!("Execution detail:");
    println!("  Status : {}", exec_detail.status);
    println!("  Events : {} event(s)", exec_detail.events.len());
    for event in &exec_detail.events {
        println!("    - [{}] {}", event.event_type, event.timestamp);
    }

    // List executions for this workflow
    let exec_list = client
        .list_workflow_executions(&workflow_id, None, None)
        .await?;
    println!(
        "Workflow {} has {} execution(s) (total: {})",
        workflow_id,
        exec_list.data.len(),
        exec_list.total
    );

    // =======================================================================
    // Step 6: Error Handling
    // =======================================================================
    println!("\n=== Step 6: Error Handling ===\n");

    match client.get_workflow("nonexistent-workflow-id").await {
        Ok(wf) => println!("Unexpectedly found workflow: {}", wf.id),
        Err(VertebraError::Api {
            status_code,
            code,
            message,
            ..
        }) => {
            println!("Caught expected API error:");
            println!("  Status : {}", status_code);
            println!("  Code   : {}", code);
            println!("  Message: {}", message);
        }
        Err(other) => println!("Unexpected error type: {}", other),
    }

    // =======================================================================
    // Step 7: Cleanup
    // =======================================================================
    println!("\n=== Step 7: Cleanup ===\n");

    let deleted = client.delete_workflow(&workflow_id).await?;
    println!(
        "Deleted workflow {}: {}",
        deleted.id, deleted.deleted
    );

    println!("\nAll steps completed successfully!");
    Ok(())
}
