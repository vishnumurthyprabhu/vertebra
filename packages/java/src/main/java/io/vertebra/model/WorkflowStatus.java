package io.vertebra.model;

import com.fasterxml.jackson.annotation.JsonValue;

/**
 * Workflow lifecycle status.
 */
public enum WorkflowStatus {
    DRAFT("draft"),
    ACTIVE("active"),
    PAUSED("paused"),
    ARCHIVED("archived");

    private final String value;

    WorkflowStatus(String value) {
        this.value = value;
    }

    @JsonValue
    public String getValue() {
        return value;
    }

    public static WorkflowStatus fromValue(String value) {
        for (WorkflowStatus status : values()) {
            if (status.value.equals(value)) {
                return status;
            }
        }
        throw new IllegalArgumentException("Unknown workflow status: " + value);
    }
}
