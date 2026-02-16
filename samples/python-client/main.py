"""
Vertebra Python Client Sample -- Task Manager

A tutorial script that walks through the full Vertebra Python SDK lifecycle:
creating workflows, managing permissions, executing workflows, LLM generation,
and error handling.  Connects to the JS Express server on localhost:3000.

Usage:
    pip install -r requirements.txt
    python main.py
"""

import asyncio
import json
import os

from vertebra import VertebraClient, VertebraAPIError, VertebraConnectionError


# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------

BASE_URL = os.environ.get("VERTEBRA_URL", "http://localhost:3000/api")
API_KEY = os.environ.get("VERTEBRA_API_KEY", "vbr_demo")

# WDL definition used throughout the demo
WORKFLOW_DEFINITION = {
    "version": "1",
    "id": "task-notification",
    "name": "Task Notification Workflow",
    "trigger": {"type": "event", "event": "task.created"},
    "permissions": ["notifications:send"],
    "steps": [
        {
            "id": "notify-assignee",
            "type": "api_call",
            "api": "notifyUser",
            "input": {
                "to": "{{ trigger.data.assignee }}",
                "message": "New task assigned: {{ trigger.data.title }}",
            },
        }
    ],
}

TRIGGER_DATA = {
    "title": "Review PR #42",
    "assignee": "alice",
    "creator": "bob",
    "priority": "high",
}


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def pretty(label: str, data) -> None:
    """Print a label followed by pretty-printed JSON."""
    if isinstance(data, dict) or isinstance(data, list):
        print(f"  {label}: {json.dumps(data, indent=2)}")
    else:
        print(f"  {label}: {data}")


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

async def main() -> None:
    print(f"Vertebra Python Client Sample")
    print(f"Base URL : {BASE_URL}")
    print(f"API Key  : {API_KEY[:8]}...")
    print()

    async with VertebraClient(BASE_URL, api_key=API_KEY) as client:

        # ===================================================================
        # Step 1: Connect & Health Check
        # ===================================================================
        print("=== Step 1: Connect & Health Check ===")
        health = await client.health()
        pretty("Health", health)
        print()

        # ===================================================================
        # Step 2: Create Workflow (hardcoded WDL)
        # ===================================================================
        print("=== Step 2: Create Workflow (hardcoded WDL) ===")
        workflow = await client.create_workflow(
            name="Task Notification Workflow",
            definition=WORKFLOW_DEFINITION,
            user_id="user-1",
            description="Notify assignee when a new task is created",
        )
        workflow_id = workflow["id"]
        print(f"  Created workflow: {workflow_id}")
        pretty("Workflow", workflow)
        print()

        # ===================================================================
        # Step 3: Workflow Lifecycle
        # ===================================================================
        print("=== Step 3: Workflow Lifecycle ===")

        # Get the workflow we just created
        fetched = await client.get_workflow(workflow_id)
        print(f"  Fetched workflow name: {fetched.get('name')}")

        # Update: activate the workflow
        updated = await client.update_workflow(workflow_id, status="active")
        print(f"  Updated status: {updated.get('status')}")

        # List workflows for user-1
        listing = await client.list_workflows(user_id="user-1")
        workflows = listing.get("workflows", listing.get("data", []))
        print(f"  Total workflows for user-1: {len(workflows)}")
        print()

        # ===================================================================
        # Step 4: Grant Permissions
        # ===================================================================
        print("=== Step 4: Grant Permissions ===")

        grant_result = await client.grant_permission(
            workflow_id=workflow_id,
            user_id="alice",
            permission="execute",
            granted_by="user-1",
        )
        print(f"  Granted 'execute' to alice")
        pretty("Grant result", grant_result)

        grant_result2 = await client.grant_permission(
            workflow_id=workflow_id,
            user_id="alice",
            permission="read",
            granted_by="user-1",
        )
        print(f"  Granted 'read' to alice")

        # List permissions
        perms = await client.list_permissions(workflow_id)
        pretty("Permissions", perms)

        # Revoke one permission
        revoke_result = await client.revoke_permission(
            workflow_id=workflow_id,
            user_id="alice",
            permission="read",
        )
        print(f"  Revoked 'read' from alice")

        perms_after = await client.list_permissions(workflow_id)
        pretty("Permissions after revoke", perms_after)
        print()

        # ===================================================================
        # Step 5: Execute Workflow
        # ===================================================================
        print("=== Step 5: Execute Workflow ===")

        execution = await client.execute_workflow(
            workflow_id=workflow_id,
            trigger_data=TRIGGER_DATA,
            user_id="alice",
        )
        execution_id = execution.get("id", execution.get("executionId"))
        print(f"  Execution started: {execution_id}")
        pretty("Execution", execution)

        # Fetch execution details
        if execution_id:
            exec_detail = await client.get_execution(execution_id)
            print(f"  Execution status: {exec_detail.get('status')}")

        # List executions for this workflow
        exec_list = await client.list_workflow_executions(workflow_id)
        executions = exec_list.get("executions", exec_list.get("data", []))
        print(f"  Total executions for workflow: {len(executions)}")
        print()

        # ===================================================================
        # Step 6: LLM Generation (optional)
        # ===================================================================
        print("=== Step 6: LLM Generation (optional) ===")
        try:
            gen_result = await client.generate_workflow(
                description="When a GitHub PR is merged, post a Slack message to #releases"
            )
            pretty("Generated", gen_result)

            session_id = gen_result.get("sessionId")
            if session_id:
                refined = await client.refine_workflow(
                    session_id=session_id,
                    feedback="Also include the PR author in the message",
                )
                pretty("Refined", refined)

                accepted = await client.accept_description(session_id=session_id)
                pretty("Accepted WDL", accepted)
        except VertebraAPIError as e:
            if e.status_code == 501:
                print("  LLM not configured, skipping")
            else:
                print(f"  LLM generation failed: {e}")
        print()

        # ===================================================================
        # Step 7: Error Handling
        # ===================================================================
        print("=== Step 7: Error Handling ===")

        # 7a: Try to fetch a workflow that does not exist (404)
        print("  7a: Fetching nonexistent workflow...")
        try:
            await client.get_workflow("nonexistent-workflow-id-12345")
        except VertebraAPIError as e:
            print(f"  Caught VertebraAPIError: status={e.status_code}, message={e.message}")
        except Exception as e:
            print(f"  Caught unexpected error: {e}")

        # 7b: Try connecting to a wrong URL
        print("  7b: Connecting to wrong URL...")
        try:
            async with VertebraClient("http://localhost:19999/api", api_key="bad") as bad_client:
                await bad_client.health()
        except VertebraConnectionError as e:
            print(f"  Caught VertebraConnectionError: {e.message}")
        except Exception as e:
            print(f"  Caught connection error: {e}")
        print()

        # ===================================================================
        # Step 8: Cleanup
        # ===================================================================
        print("=== Step 8: Cleanup ===")
        delete_result = await client.delete_workflow(workflow_id)
        print(f"  Deleted workflow {workflow_id}")
        pretty("Delete result", delete_result)

        # Verify deletion
        try:
            await client.get_workflow(workflow_id)
            print("  WARNING: workflow still exists after delete")
        except VertebraAPIError as e:
            print(f"  Confirmed: workflow no longer accessible (status={e.status_code})")
        except Exception as e:
            print(f"  Confirmed: workflow gone ({e})")
        print()

    print("Done! All steps completed successfully.")


if __name__ == "__main__":
    asyncio.run(main())
