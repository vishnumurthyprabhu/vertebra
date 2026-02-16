# Vertebra Python Client Sample -- Task Manager

A tutorial script that walks through the full Vertebra Python SDK lifecycle: creating workflows, managing permissions, executing workflows, LLM generation, and error handling. Connects to the JS Express server running on `localhost:3000`.

## What You'll Learn

- Connect to the Vertebra API with `VertebraClient` using async context manager
- Create a workflow from a hardcoded WDL definition (dict)
- Manage the workflow lifecycle: get, update status, list
- Grant and revoke permissions for other users
- Execute a workflow with trigger data and inspect execution results
- Use LLM-powered workflow generation (optional, requires `ANTHROPIC_API_KEY` on the server)
- Handle `VertebraAPIError` (HTTP 4xx/5xx) and `VertebraConnectionError` gracefully
- Clean up by deleting the workflow and confirming deletion

## Prerequisites

- Python 3.11+
- The JS Express server running (`samples/javascript-express`)

## Setup

Start the JS Express server first:

```bash
cd samples/javascript-express
npm install
npm start
```

Then, in a separate terminal, run the Python client:

```bash
cd samples/python-client
pip install -r requirements.txt
python main.py
```

You can override the default connection settings with environment variables:

```bash
export VERTEBRA_URL=http://localhost:3000/api
export VERTEBRA_API_KEY=vbr_demo
python main.py
```

## Expected Output

Each step prints a labeled header and its results:

| Step | Description | What Happens |
|------|-------------|--------------|
| 1 | Connect & Health Check | Connects to the API and prints the health status |
| 2 | Create Workflow | Creates a "Task Notification Workflow" with a WDL definition |
| 3 | Workflow Lifecycle | Fetches, activates, and lists workflows for `user-1` |
| 4 | Grant Permissions | Grants `execute` and `read` to alice, then revokes `read` |
| 5 | Execute Workflow | Triggers the workflow with sample task data, inspects execution |
| 6 | LLM Generation (optional) | Attempts NL workflow generation; skips if LLM is not configured (501) |
| 7 | Error Handling | Demonstrates 404 handling and connection error handling |
| 8 | Cleanup | Deletes the workflow and confirms it is gone |

## Note

This client requires the JS Express server to be running. If the server is not started, the script will fail at Step 1 with a `VertebraConnectionError`.
