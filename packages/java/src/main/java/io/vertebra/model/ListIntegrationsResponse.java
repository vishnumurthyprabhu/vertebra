package io.vertebra.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;

/**
 * Response from GET /integrations.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public class ListIntegrationsResponse {

    @JsonProperty("data")
    private List<IntegrationInfo> data;

    public ListIntegrationsResponse() {}

    public List<IntegrationInfo> getData() { return data; }
    public void setData(List<IntegrationInfo> data) { this.data = data; }
}
