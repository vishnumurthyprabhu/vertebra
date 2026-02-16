//! # vertebra-rs
//!
//! Rust SDK for the [Vertebra](https://github.com/vertebra-ai/vertebra) durable
//! workflow engine. Provides typed async methods for all 22 HTTP API endpoints
//! across the VertebraRouter, WorkflowAPIRouter, and IntegrationHubRouter.
//!
//! ## Quick start
//!
//! ```rust,ignore
//! use vertebra_rs::VertebraClient;
//!
//! #[tokio::main]
//! async fn main() -> Result<(), vertebra_rs::VertebraError> {
//!     let client = VertebraClient::new(
//!         "http://localhost:3000",
//!         Some("vbr_my_api_key".into()),
//!     );
//!
//!     // List workflows
//!     let workflows = client.list_workflows(None).await?;
//!     println!("Found {} workflows", workflows.total);
//!
//!     // Health check
//!     let health = client.health_check().await?;
//!     println!("Status: {}", health.status);
//!
//!     Ok(())
//! }
//! ```
//!
//! ## Macros
//!
//! The [`define_api!`] and [`define_trigger!`] macros reduce boilerplate when
//! building applications on top of the SDK. See their documentation for usage
//! examples.

pub mod client;
pub mod error;
pub mod macros;
pub mod types;

// Re-export primary types at the crate root for convenience.
pub use client::VertebraClient;
pub use error::VertebraError;
pub use types::*;

// Re-export macro helpers (used by define_api! macro expansion).
#[doc(hidden)]
pub use macros::{__apply_auth, __handle_response};
