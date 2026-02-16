package io.vertebra.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * Standard error response returned by all endpoints on failure.
 *
 * <p>Format: {@code { "error": { "code": "...", "message": "...", "details": ... } }}
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public class ErrorResponse {

    @JsonProperty("error")
    private ErrorDetail error;

    public ErrorResponse() {}

    public ErrorDetail getError() { return error; }
    public void setError(ErrorDetail error) { this.error = error; }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class ErrorDetail {

        @JsonProperty("code")
        private String code;

        @JsonProperty("message")
        private String message;

        @JsonProperty("details")
        private Object details;

        public ErrorDetail() {}

        public String getCode() { return code; }
        public void setCode(String code) { this.code = code; }

        public String getMessage() { return message; }
        public void setMessage(String message) { this.message = message; }

        public Object getDetails() { return details; }
        public void setDetails(Object details) { this.details = details; }
    }
}
