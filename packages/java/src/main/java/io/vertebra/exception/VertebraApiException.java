package io.vertebra.exception;

/**
 * Raised when the Vertebra API returns an error response.
 *
 * <p>Mirrors the protocol error format: {@code { error: { code, message, details? } }}.
 */
public class VertebraApiException extends VertebraException {

    private final int statusCode;
    private final String code;
    private final Object details;

    public VertebraApiException(int statusCode, String code, String message, Object details) {
        super(String.format("[%d] %s: %s", statusCode, code, message));
        this.statusCode = statusCode;
        this.code = code;
        this.details = details;
    }

    public VertebraApiException(int statusCode, String code, String message) {
        this(statusCode, code, message, null);
    }

    /** The HTTP status code from the API response. */
    public int getStatusCode() {
        return statusCode;
    }

    /** The error code string from the API response (e.g. "NOT_FOUND", "VALIDATION_ERROR"). */
    public String getCode() {
        return code;
    }

    /** Optional additional error details from the API response. */
    public Object getDetails() {
        return details;
    }
}
