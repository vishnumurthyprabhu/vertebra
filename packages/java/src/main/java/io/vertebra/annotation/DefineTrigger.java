package io.vertebra.annotation;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * Annotation to register a method as a Vertebra trigger handler.
 *
 * <p>Usage:
 * <pre>{@code
 * @DefineTrigger(name = "on_new_order", event = "order.created")
 * public void onNewOrder(Map<String, Object> eventData) {
 *     // handle event
 * }
 * }</pre>
 */
@Documented
@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.METHOD)
public @interface DefineTrigger {

    /** Unique name for this trigger. */
    String name();

    /** The event type this trigger listens for (e.g. "order.created"). */
    String event();

    /** Human-readable description. */
    String description() default "";
}
