//! Error types for the Vertebra Rust SDK.
//!
//! All errors returned by the SDK are represented by [`VertebraError`], which
//! covers API-level errors, network failures, and serialization problems.

use serde::{Deserialize, Serialize};

/// Wire format for error responses from the Vertebra API.
///
/// Endpoints may return either:
/// ```json
/// { "error": { "code": "NOT_FOUND", "message": "...", "details": ... } }
/// ```
/// or a simpler format:
/// ```json
/// { "error": "Workflow not found: some-id" }
/// ```
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ErrorResponseBody {
    pub error: ErrorDetail,
}

/// Simpler error format where error is just a string message.
#[derive(Debug, Clone, Deserialize)]
pub struct SimpleErrorBody {
    pub error: String,
}

/// Inner error detail within an [`ErrorResponseBody`].
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ErrorDetail {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<serde_json::Value>,
}

/// Unified error type for all Vertebra SDK operations.
#[derive(Debug, thiserror::Error)]
pub enum VertebraError {
    /// The API returned an error response with a structured body.
    #[error("[{status_code}] {code}: {message}")]
    Api {
        status_code: u16,
        code: String,
        message: String,
        details: Option<serde_json::Value>,
    },

    /// A network or connection error occurred.
    #[error("connection error: {0}")]
    Connection(#[from] reqwest::Error),

    /// Failed to serialize or deserialize JSON.
    #[error("serialization error: {0}")]
    Serialization(#[from] serde_json::Error),

    /// The API returned a non-success status but the body could not be parsed
    /// as a standard error response.
    #[error("[{status_code}] unexpected error response: {body}")]
    UnexpectedResponse { status_code: u16, body: String },
}

impl VertebraError {
    /// Construct an [`Api`](VertebraError::Api) variant from the structured
    /// error response body and HTTP status code.
    pub fn from_api_response(status_code: u16, body: ErrorResponseBody) -> Self {
        Self::Api {
            status_code,
            code: body.error.code,
            message: body.error.message,
            details: body.error.details,
        }
    }

    /// Construct an [`Api`](VertebraError::Api) variant from a simple string
    /// error message (e.g. `{"error": "Workflow not found"}`).
    pub fn from_simple_error(status_code: u16, body: SimpleErrorBody) -> Self {
        Self::Api {
            status_code,
            code: "UNKNOWN".into(),
            message: body.error,
            details: None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn api_error_display() {
        let err = VertebraError::Api {
            status_code: 404,
            code: "NOT_FOUND".into(),
            message: "Workflow not found".into(),
            details: None,
        };
        assert_eq!(err.to_string(), "[404] NOT_FOUND: Workflow not found");
    }

    #[test]
    fn error_response_body_roundtrip() {
        let json = r#"{"error":{"code":"VALIDATION_ERROR","message":"Invalid","details":["a","b"]}}"#;
        let parsed: ErrorResponseBody = serde_json::from_str(json).unwrap();
        assert_eq!(parsed.error.code, "VALIDATION_ERROR");
        assert_eq!(parsed.error.message, "Invalid");
        assert!(parsed.error.details.is_some());

        let serialized = serde_json::to_string(&parsed).unwrap();
        let reparsed: ErrorResponseBody = serde_json::from_str(&serialized).unwrap();
        assert_eq!(reparsed.error.code, "VALIDATION_ERROR");
    }

    #[test]
    fn from_api_response_constructs_correctly() {
        let body = ErrorResponseBody {
            error: ErrorDetail {
                code: "RATE_LIMITED".into(),
                message: "Too many requests".into(),
                details: None,
            },
        };
        let err = VertebraError::from_api_response(429, body);
        match err {
            VertebraError::Api {
                status_code,
                code,
                message,
                ..
            } => {
                assert_eq!(status_code, 429);
                assert_eq!(code, "RATE_LIMITED");
                assert_eq!(message, "Too many requests");
            }
            _ => panic!("expected Api variant"),
        }
    }
}
