package io.vertebra.exception;

/**
 * Raised when the SDK cannot connect to the Vertebra API.
 */
public class VertebraConnectionException extends VertebraException {

    public VertebraConnectionException(String message) {
        super(message);
    }

    public VertebraConnectionException(String message, Throwable cause) {
        super(message, cause);
    }
}
