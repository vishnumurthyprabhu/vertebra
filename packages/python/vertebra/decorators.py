"""
Decorators for registering Vertebra APIs and triggers.

Usage:
    from vertebra import define_api, define_trigger

    @define_api(name="my_api", description="Does something useful")
    async def my_api_handler(request):
        return {"result": "ok"}

    @define_trigger(name="on_new_order", event="order.created")
    async def on_new_order(event_data):
        ...
"""

from typing import Any, Callable, Dict, List, Optional, TypeVar

F = TypeVar("F", bound=Callable[..., Any])

# Global registries for defined APIs and triggers
_registered_apis: List[Dict[str, Any]] = []
_registered_triggers: List[Dict[str, Any]] = []


def define_api(
    name: str,
    description: str = "",
    method: str = "POST",
    path: Optional[str] = None,
) -> Callable[[F], F]:
    """
    Decorator to register a function as a Vertebra API endpoint.

    Args:
        name: Unique name for this API.
        description: Human-readable description.
        method: HTTP method (default POST).
        path: Custom path (defaults to /{name}).
    """

    def decorator(func: F) -> F:
        registration = {
            "name": name,
            "description": description,
            "method": method,
            "path": path or f"/{name}",
            "handler": func,
        }
        _registered_apis.append(registration)
        func._vertebra_api = registration  # type: ignore[attr-defined]
        return func

    return decorator


def define_trigger(
    name: str,
    event: str,
    description: str = "",
) -> Callable[[F], F]:
    """
    Decorator to register a function as a Vertebra trigger handler.

    Args:
        name: Unique name for this trigger.
        event: The event type this trigger listens for (e.g. "order.created").
        description: Human-readable description.
    """

    def decorator(func: F) -> F:
        registration = {
            "name": name,
            "event": event,
            "description": description,
            "handler": func,
        }
        _registered_triggers.append(registration)
        func._vertebra_trigger = registration  # type: ignore[attr-defined]
        return func

    return decorator


def get_registered_apis() -> List[Dict[str, Any]]:
    """Return all APIs registered via @define_api."""
    return list(_registered_apis)


def get_registered_triggers() -> List[Dict[str, Any]]:
    """Return all triggers registered via @define_trigger."""
    return list(_registered_triggers)


def clear_registrations() -> None:
    """Clear all registered APIs and triggers. Useful for testing."""
    _registered_apis.clear()
    _registered_triggers.clear()
