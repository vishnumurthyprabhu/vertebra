package io.vertebra.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * Response from DELETE /workflows/:id.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public class DeleteWorkflowResponse {

    @JsonProperty("deleted")
    private boolean deleted;

    @JsonProperty("id")
    private String id;

    public DeleteWorkflowResponse() {}

    public boolean isDeleted() { return deleted; }
    public void setDeleted(boolean deleted) { this.deleted = deleted; }

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
}
