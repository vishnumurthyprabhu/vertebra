package io.vertebra.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * Response from POST /workflows/generate/accept.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public class AcceptDescriptionResponse {

    @JsonProperty("sessionId")
    private String sessionId;

    @JsonProperty("wdl")
    private Object wdl;

    @JsonProperty("description")
    private Object description;

    @JsonProperty("state")
    private Object state;

    @JsonProperty("validation")
    private ValidationInfo validation;

    public AcceptDescriptionResponse() {}

    public String getSessionId() { return sessionId; }
    public void setSessionId(String sessionId) { this.sessionId = sessionId; }

    public Object getWdl() { return wdl; }
    public void setWdl(Object wdl) { this.wdl = wdl; }

    public Object getDescription() { return description; }
    public void setDescription(Object description) { this.description = description; }

    public Object getState() { return state; }
    public void setState(Object state) { this.state = state; }

    public ValidationInfo getValidation() { return validation; }
    public void setValidation(ValidationInfo validation) { this.validation = validation; }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class ValidationInfo {

        @JsonProperty("valid")
        private boolean valid;

        @JsonProperty("stage")
        private String stage;

        @JsonProperty("errors")
        private Object[] errors;

        public ValidationInfo() {}

        public boolean isValid() { return valid; }
        public void setValid(boolean valid) { this.valid = valid; }

        public String getStage() { return stage; }
        public void setStage(String stage) { this.stage = stage; }

        public Object[] getErrors() { return errors; }
        public void setErrors(Object[] errors) { this.errors = errors; }
    }
}
