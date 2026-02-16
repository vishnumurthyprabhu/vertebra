package io.vertebra.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;

/**
 * Response from GET /workflows/:id/permissions.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public class ListPermissionsResponse {

    @JsonProperty("data")
    private List<Object> data;

    @JsonProperty("workflowId")
    private String workflowId;

    public ListPermissionsResponse() {}

    public List<Object> getData() { return data; }
    public void setData(List<Object> data) { this.data = data; }

    public String getWorkflowId() { return workflowId; }
    public void setWorkflowId(String workflowId) { this.workflowId = workflowId; }
}
