package io.vertebra.spring;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Spring Boot configuration properties for the Vertebra SDK.
 *
 * <p>Configure in {@code application.yml}:
 * <pre>
 * vertebra:
 *   base-url: http://localhost:3000
 *   api-key: vbr_your_api_key
 *   timeout-seconds: 30
 * </pre>
 */
@ConfigurationProperties(prefix = "vertebra")
public class VertebraProperties {

    /** Base URL of the Vertebra API. */
    private String baseUrl = "http://localhost:3000";

    /** API key for authentication (format: vbr_...). */
    private String apiKey;

    /** Request timeout in seconds. */
    private int timeoutSeconds = 30;

    public String getBaseUrl() { return baseUrl; }
    public void setBaseUrl(String baseUrl) { this.baseUrl = baseUrl; }

    public String getApiKey() { return apiKey; }
    public void setApiKey(String apiKey) { this.apiKey = apiKey; }

    public int getTimeoutSeconds() { return timeoutSeconds; }
    public void setTimeoutSeconds(int timeoutSeconds) { this.timeoutSeconds = timeoutSeconds; }
}
