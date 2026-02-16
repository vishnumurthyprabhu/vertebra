package io.vertebra.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;

/**
 * Response from GET /workflows/:id/executions.
 * Extends the paginated list with a workflowId field.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public class WorkflowExecutionsList {

    @JsonProperty("data")
    private List<ExecutionResource> data;

    @JsonProperty("total")
    private int total;

    @JsonProperty("limit")
    private int limit;

    @JsonProperty("offset")
    private int offset;

    @JsonProperty("workflowId")
    private String workflowId;

    public WorkflowExecutionsList() {}

    public List<ExecutionResource> getData() { return data; }
    public void setData(List<ExecutionResource> data) { this.data = data; }

    public int getTotal() { return total; }
    public void setTotal(int total) { this.total = total; }

    public int getLimit() { return limit; }
    public void setLimit(int limit) { this.limit = limit; }

    public int getOffset() { return offset; }
    public void setOffset(int offset) { this.offset = offset; }

    public String getWorkflowId() { return workflowId; }
    public void setWorkflowId(String workflowId) { this.workflowId = workflowId; }
}
