package io.vertebra.annotation;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * Annotation to register a method as a Vertebra API endpoint.
 *
 * <p>Usage:
 * <pre>{@code
 * @DefineApi(name = "my_api", description = "Does something useful", method = "POST")
 * public Object myApiHandler(Map<String, Object> request) {
 *     return Map.of("result", "ok");
 * }
 * }</pre>
 */
@Documented
@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.METHOD)
public @interface DefineApi {

    /** Unique name for this API endpoint. */
    String name();

    /** Human-readable description. */
    String description() default "";

    /** HTTP method (default POST). */
    String method() default "POST";

    /** Custom path. Defaults to {@code /<name>} if not specified. */
    String path() default "";
}
