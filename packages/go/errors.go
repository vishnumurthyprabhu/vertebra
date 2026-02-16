package vertebra

import (
	"encoding/json"
	"fmt"
)

// ErrorDetail is the inner error detail within a structured error response.
type ErrorDetail struct {
	Code    string          `json:"code"`
	Message string          `json:"message"`
	Details json.RawMessage `json:"details,omitempty"`
}

// errorResponseBody is the structured error format: {"error": {"code": ..., "message": ...}}.
type errorResponseBody struct {
	Error ErrorDetail `json:"error"`
}

// simpleErrorBody is the simple error format: {"error": "message string"}.
type simpleErrorBody struct {
	Error string `json:"error"`
}

// APIError represents an error returned by the Vertebra API.
type APIError struct {
	StatusCode int
	Code       string
	Message    string
	Details    json.RawMessage
}

func (e *APIError) Error() string {
	return fmt.Sprintf("[%d] %s: %s", e.StatusCode, e.Code, e.Message)
}

// ConnectionError represents a network or connection failure.
type ConnectionError struct {
	Err error
}

func (e *ConnectionError) Error() string {
	return fmt.Sprintf("connection error: %v", e.Err)
}

func (e *ConnectionError) Unwrap() error {
	return e.Err
}

// parseErrorResponse attempts to parse an error response body in either format.
func parseErrorResponse(statusCode int, body []byte) error {
	// Try structured format first: {"error": {"code": ..., "message": ...}}
	var structured errorResponseBody
	if err := json.Unmarshal(body, &structured); err == nil && structured.Error.Code != "" {
		return &APIError{
			StatusCode: statusCode,
			Code:       structured.Error.Code,
			Message:    structured.Error.Message,
			Details:    structured.Error.Details,
		}
	}

	// Try simple format: {"error": "message string"}
	var simple simpleErrorBody
	if err := json.Unmarshal(body, &simple); err == nil && simple.Error != "" {
		return &APIError{
			StatusCode: statusCode,
			Code:       "UNKNOWN",
			Message:    simple.Error,
		}
	}

	// Fall back to raw body
	return &APIError{
		StatusCode: statusCode,
		Code:       "UNKNOWN",
		Message:    string(body),
	}
}
