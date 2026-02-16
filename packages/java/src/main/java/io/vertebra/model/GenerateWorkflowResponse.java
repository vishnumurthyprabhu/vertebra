package io.vertebra.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * Response from POST /workflows/generate and POST /workflows/generate/refine.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public class GenerateWorkflowResponse {

    @JsonProperty("sessionId")
    private String sessionId;

    @JsonProperty("description")
    private Object description;

    @JsonProperty("state")
    private Object state;

    public GenerateWorkflowResponse() {}

    public String getSessionId() { return sessionId; }
    public void setSessionId(String sessionId) { this.sessionId = sessionId; }

    public Object getDescription() { return description; }
    public void setDescription(Object description) { this.description = description; }

    public Object getState() { return state; }
    public void setState(Object state) { this.state = state; }
}
