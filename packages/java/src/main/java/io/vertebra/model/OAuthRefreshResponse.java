package io.vertebra.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * Response from POST /integrations/:name/oauth/refresh.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public class OAuthRefreshResponse {

    @JsonProperty("success")
    private boolean success;

    @JsonProperty("integrationName")
    private String integrationName;

    @JsonProperty("userId")
    private String userId;

    public OAuthRefreshResponse() {}

    public boolean isSuccess() { return success; }
    public void setSuccess(boolean success) { this.success = success; }

    public String getIntegrationName() { return integrationName; }
    public void setIntegrationName(String integrationName) { this.integrationName = integrationName; }

    public String getUserId() { return userId; }
    public void setUserId(String userId) { this.userId = userId; }
}
