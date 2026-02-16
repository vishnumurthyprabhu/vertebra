package io.vertebra.spring;

import io.vertebra.client.VertebraClient;
import org.springframework.boot.autoconfigure.condition.ConditionalOnClass;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.time.Duration;

/**
 * Spring Boot auto-configuration for the Vertebra SDK.
 *
 * <p>Automatically creates a {@link VertebraClient} bean when:
 * <ul>
 *   <li>{@code vertebra.api-key} is set</li>
 *   <li>No other {@link VertebraClient} bean is already defined</li>
 * </ul>
 */
@Configuration
@ConditionalOnClass(VertebraClient.class)
@ConditionalOnProperty(prefix = "vertebra", name = "api-key")
@EnableConfigurationProperties(VertebraProperties.class)
public class VertebraAutoConfiguration {

    @Bean
    @ConditionalOnMissingBean
    public VertebraClient vertebraClient(VertebraProperties properties) {
        return new VertebraClient(
                properties.getBaseUrl(),
                properties.getApiKey(),
                Duration.ofSeconds(properties.getTimeoutSeconds())
        );
    }
}
