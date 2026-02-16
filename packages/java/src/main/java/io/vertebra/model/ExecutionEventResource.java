package io.vertebra.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * Execution event resource.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public class ExecutionEventResource {

    @JsonProperty("id")
    private String id;

    @JsonProperty("executionId")
    private String executionId;

    @JsonProperty("type")
    private String type;

    /** JSON-serialized event payload. */
    @JsonProperty("payload")
    private String payload;

    @JsonProperty("timestamp")
    private String timestamp;

    public ExecutionEventResource() {}

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }

    public String getExecutionId() { return executionId; }
    public void setExecutionId(String executionId) { this.executionId = executionId; }

    public String getType() { return type; }
    public void setType(String type) { this.type = type; }

    public String getPayload() { return payload; }
    public void setPayload(String payload) { this.payload = payload; }

    public String getTimestamp() { return timestamp; }
    public void setTimestamp(String timestamp) { this.timestamp = timestamp; }
}
