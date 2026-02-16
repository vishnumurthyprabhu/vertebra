package io.vertebra.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;
import java.util.Map;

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

    @JsonProperty("triggerData")
    private Map<String, Object> triggerData;

    @JsonProperty("result")
    private Object result;

    @JsonProperty("error")
    private String error;

    @JsonProperty("startedAt")
    private String startedAt;

    @JsonProperty("completedAt")
    private String completedAt;

    @JsonProperty("events")
    private List<ExecutionEventResource> events;

    public GetExecutionResponse() {}

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }

    public String getWorkflowId() { return workflowId; }
    public void setWorkflowId(String workflowId) { this.workflowId = workflowId; }

    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }

    public Map<String, Object> getTriggerData() { return triggerData; }
    public void setTriggerData(Map<String, Object> triggerData) { this.triggerData = triggerData; }

    public Object getResult() { return result; }
    public void setResult(Object result) { this.result = result; }

    public String getError() { return error; }
    public void setError(String error) { this.error = error; }

    public String getStartedAt() { return startedAt; }
    public void setStartedAt(String startedAt) { this.startedAt = startedAt; }

    public String getCompletedAt() { return completedAt; }
    public void setCompletedAt(String completedAt) { this.completedAt = completedAt; }

    public List<ExecutionEventResource> getEvents() { return events; }
    public void setEvents(List<ExecutionEventResource> events) { this.events = events; }
}
