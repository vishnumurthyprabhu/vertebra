package io.vertebra.exception;

/**
 * Base exception for all Vertebra SDK errors.
 */
public class VertebraException extends RuntimeException {

    public VertebraException(String message) {
        super(message);
    }

    public VertebraException(String message, Throwable cause) {
        super(message, cause);
    }
}
