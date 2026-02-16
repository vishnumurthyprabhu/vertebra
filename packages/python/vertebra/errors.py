"""
Error classes for the Vertebra Python SDK.
"""

from typing import Any, Optional


class VertebraError(Exception):
    """Base exception for all Vertebra SDK errors."""

    def __init__(self, message: str) -> None:
        self.message = message
        super().__init__(message)


class VertebraAPIError(VertebraError):
    """
    Raised when the Vertebra API returns an error response.

    Attributes:
        status_code: The HTTP status code.
        code: The error code string from the API response.
        message: The human-readable error message.
        details: Optional additional error details.
    """

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        details: Optional[Any] = None,
    ) -> None:
        self.status_code = status_code
        self.code = code
        self.details = details
        super().__init__(f"[{status_code}] {code}: {message}")


class VertebraConnectionError(VertebraError):
    """Raised when the SDK cannot connect to the Vertebra API."""

    pass
