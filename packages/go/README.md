# @vertebra/go

Go client library for the Vertebra workflow engine API.

## Installation

```bash
go get github.com/vertebra-dev/vertebra-go
```

## Usage

```go
package main

import (
	"encoding/json"
	"fmt"

	vertebra "github.com/vertebra-dev/vertebra-go"
)

func main() {
	client := vertebra.NewClient("http://localhost:3000/api", "")

	// Health check
	health, _ := client.HealthCheck()
	fmt.Println(health.Status)

	// Create workflow
	wf, _ := client.CreateWorkflow(&vertebra.CreateWorkflowRequest{
		Name:       "My Workflow",
		Definition: json.RawMessage(`{"version":"1","id":"my-wf","name":"My Workflow","trigger":{"type":"manual"},"steps":[]}`),
		UserID:     "user-1",
	})
	fmt.Println(wf.ID)

	// Execute workflow
	exec, _ := client.ExecuteWorkflow(wf.ID, &vertebra.ExecuteWorkflowRequest{})
	fmt.Println(exec.Status)
}
```

## API Coverage

All 22 protocol endpoints across 3 routers:

- **VertebraRouter** (8) — Workflow CRUD, execution CRUD
- **WorkflowAPIRouter** (7) — Generate, refine, accept, permissions
- **IntegrationHubRouter** (7) — Integrations, OAuth, health

## Error Handling

```go
_, err := client.GetWorkflow("nonexistent")
var apiErr *vertebra.APIError
if errors.As(err, &apiErr) {
	fmt.Printf("[%d] %s: %s\n", apiErr.StatusCode, apiErr.Code, apiErr.Message)
}
```
