# Vertebra Rust SDK

Async Rust client for the Vertebra workflow engine API, built on `reqwest` and `tokio`.

## Installation

```toml
[dependencies]
vertebra-rs = { path = "packages/rust" }
tokio = { version = "1", features = ["full"] }
```

## Usage

```rust
use vertebra_rs::{VertebraClient, CreateWorkflowRequest, ExecuteWorkflowRequest};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let client = VertebraClient::new("http://localhost:3000/api", Some("vbr_demo".into()));

    // Health check
    let health = client.health_check().await?;

    // Workflow CRUD
    let workflow = client.create_workflow(&CreateWorkflowRequest {
        name: "My Workflow".into(),
        definition: serde_json::json!({...}),
        user_id: "user-1".into(),
        description: None,
    }).await?;

    // Execute
    let execution = client.execute_workflow(&workflow.id, &ExecuteWorkflowRequest {
        trigger_data: Some(serde_json::json!({"key": "value"})),
        user_id: Some("user-1".into()),
    }).await?;

    // Permissions
    client.grant_permission(&workflow.id, &GrantPermissionRequest {
        user_id: "alice".into(),
        permission: "execute".into(),
        granted_by: "user-1".into(),
    }).await?;

    Ok(())
}
```

## Error Handling

```rust
match client.get_workflow("nonexistent").await {
    Err(VertebraError::Api { status_code, code, message, .. }) => {
        println!("API error: [{status_code}] {code}: {message}");
    }
    Err(VertebraError::Connection(e)) => println!("Connection: {e}"),
    _ => {}
}
```

## Requirements

- Rust 1.65+ (edition 2021)

## See Also

- [Rust client sample](../../samples/rust-client/) for a complete tutorial
