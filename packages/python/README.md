# Vertebra Python SDK

Async Python client for the Vertebra workflow engine API.

## Installation

```bash
pip install vertebra
```

## Usage

```python
from vertebra import VertebraClient, VertebraAPIError

async with VertebraClient("http://localhost:3000/api", api_key="vbr_...") as client:
    # Health check
    health = await client.health()

    # Workflow CRUD
    workflow = await client.create_workflow(
        name="My Workflow",
        definition={...},
        user_id="user-1",
    )
    workflows = await client.list_workflows(user_id="user-1")
    await client.update_workflow(workflow["id"], status="active")

    # Execute
    execution = await client.execute_workflow(
        workflow_id=workflow["id"],
        trigger_data={"key": "value"},
        user_id="user-1",
    )

    # Permissions
    await client.grant_permission(workflow["id"], "alice", "execute", "user-1")
    await client.revoke_permission(workflow["id"], "alice", "execute")

    # LLM generation (requires ANTHROPIC_API_KEY on server)
    result = await client.generate_workflow(description="When a PR is merged, notify Slack")
    refined = await client.refine_workflow(session_id=result["sessionId"], feedback="Also tag the author")
    accepted = await client.accept_description(session_id=result["sessionId"])
```

## Error Handling

```python
try:
    await client.get_workflow("nonexistent")
except VertebraAPIError as e:
    print(f"Status: {e.status_code}, Code: {e.code}, Message: {e.message}")
except VertebraConnectionError as e:
    print(f"Connection failed: {e.message}")
```

## Requirements

- Python 3.11+
- aiohttp

## See Also

- [Python client sample](../../samples/python-client/) for a complete tutorial
