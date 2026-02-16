package io.vertebra.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * Response from POST /integrations/:name/oauth/initiate.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public class OAuthInitiateResponse {

    @JsonProperty("authorizationUrl")
    private String authorizationUrl;

    @JsonProperty("state")
    private String state;

    public OAuthInitiateResponse() {}

    public String getAuthorizationUrl() { return authorizationUrl; }
    public void setAuthorizationUrl(String authorizationUrl) { this.authorizationUrl = authorizationUrl; }

    public String getState() { return state; }
    public void setState(String state) { this.state = state; }
}
