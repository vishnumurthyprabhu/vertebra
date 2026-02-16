package io.vertebra.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;

/**
 * Response from GET /executions/:id.
 * Extends ExecutionResource with an events list.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public class GetExecutionResponse {

    @JsonProperty("id")
    private String id;

    @JsonProperty("workflowId")
    private String workflowId;

    @JsonProperty("status")
    private String status;

    /** JSON-serialized input (trigger data). */
    @JsonProperty("input")
    private String input;

    /** JSON-serialized output, null while running. */
    @JsonProperty("output")
    private String output;

    @JsonProperty("error")
    private String error;

    @JsonProperty("startedAt")
    private String startedAt;

    @JsonProperty("completedAt")
    private String completedAt;

    @JsonProperty("createdAt")
    private String createdAt;

    @JsonProperty("updatedAt")
    private String updatedAt;

    @JsonProperty("events")
    private List<ExecutionEventResource> events;

    public GetExecutionResponse() {}

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }

    public String getWorkflowId() { return workflowId; }
    public void setWorkflowId(String workflowId) { this.workflowId = workflowId; }

    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }

    public String getInput() { return input; }
    public void setInput(String input) { this.input = input; }

    public String getOutput() { return output; }
    public void setOutput(String output) { this.output = output; }

    public String getError() { return error; }
    public void setError(String error) { this.error = error; }

    public String getStartedAt() { return startedAt; }
    public void setStartedAt(String startedAt) { this.startedAt = startedAt; }

    public String getCompletedAt() { return completedAt; }
    public void setCompletedAt(String completedAt) { this.completedAt = completedAt; }

    public String getCreatedAt() { return createdAt; }
    public void setCreatedAt(String createdAt) { this.createdAt = createdAt; }

    public String getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(String updatedAt) { this.updatedAt = updatedAt; }

    public List<ExecutionEventResource> getEvents() { return events; }
    public void setEvents(List<ExecutionEventResource> events) { this.events = events; }
}
