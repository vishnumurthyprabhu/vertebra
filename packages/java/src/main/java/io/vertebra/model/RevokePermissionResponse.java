package io.vertebra.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * Response from POST /workflows/:id/permissions/revoke.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public class RevokePermissionResponse {

    @JsonProperty("revoked")
    private boolean revoked;

    @JsonProperty("userId")
    private String userId;

    @JsonProperty("workflowId")
    private String workflowId;

    @JsonProperty("permission")
    private String permission;

    public RevokePermissionResponse() {}

    public boolean isRevoked() { return revoked; }
    public void setRevoked(boolean revoked) { this.revoked = revoked; }

    public String getUserId() { return userId; }
    public void setUserId(String userId) { this.userId = userId; }

    public String getWorkflowId() { return workflowId; }
    public void setWorkflowId(String workflowId) { this.workflowId = workflowId; }

    public String getPermission() { return permission; }
    public void setPermission(String permission) { this.permission = permission; }
}
