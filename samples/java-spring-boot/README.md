# Vertebra Java Spring Boot Sample -- Task Manager

A Spring Boot application demonstrating the Vertebra durable workflow engine
Java SDK with auto-configuration, REST endpoints, and async execution.

## What You'll Learn

- Auto-configuring `VertebraClient` via Spring Boot properties
- Creating, reading, updating, listing, and deleting workflows
- Executing workflows and inspecting execution results
- Granting, listing, and revoking permissions
- Handling `VertebraApiException` and `VertebraConnectionException`
- Async workflow execution with `CompletableFuture`
- Wrapping Vertebra operations as REST endpoints with `@RestController`

## Prerequisites

- **Java 17+** (the project uses text blocks and `java.net.http.HttpClient`)
- **Maven 3.8+**
- **Vertebra JS server running** on `http://localhost:3000`

Start the server first:

```bash
cd ../../samples/javascript-express
npm install
npm start
```

## Setup

1. Install the Vertebra Java SDK into your local Maven repository:

```bash
cd ../../packages/java
mvn install -DskipTests
```

2. Build and run the sample:

```bash
cd ../../samples/java-spring-boot
mvn spring-boot:run
```

The application starts on **port 8080**. On startup, a `CommandLineRunner` bean
automatically runs the tutorial demo, walking through the full workflow
lifecycle (health check, create, update, list, permissions, execute, error
handling, and cleanup). Watch the console output for step-by-step results.

## REST Endpoints

After the tutorial demo finishes, the REST API remains available for manual
testing:

| Method | Endpoint                                      | Description            |
|--------|-----------------------------------------------|------------------------|
| POST   | `/tasks/workflows`                            | Create a workflow      |
| GET    | `/tasks/workflows`                            | List workflows         |
| GET    | `/tasks/workflows/{id}`                       | Get a workflow         |
| POST   | `/tasks/workflows/{id}/execute`               | Execute a workflow     |
| POST   | `/tasks/workflows/{id}/execute-async`         | Execute (async)        |
| GET    | `/tasks/executions/{id}`                      | Get execution details  |
| POST   | `/tasks/workflows/{id}/permissions/grant`     | Grant permission       |
| GET    | `/tasks/workflows/{id}/permissions`           | List permissions       |

### Example curl commands

```bash
# Create a workflow
curl -s -X POST http://localhost:8080/tasks/workflows | jq .

# List workflows
curl -s http://localhost:8080/tasks/workflows | jq .

# Execute a workflow
curl -s -X POST http://localhost:8080/tasks/workflows/<WORKFLOW_ID>/execute | jq .

# Get execution details
curl -s http://localhost:8080/tasks/executions/<EXECUTION_ID> | jq .

# Grant permission
curl -s -X POST http://localhost:8080/tasks/workflows/<WORKFLOW_ID>/permissions/grant \
  -H 'Content-Type: application/json' \
  -d '{"userId":"alice","permission":"execute","grantedBy":"user-1"}' | jq .

# List permissions
curl -s http://localhost:8080/tasks/workflows/<WORKFLOW_ID>/permissions | jq .
```

## Configuration

Edit `src/main/resources/application.properties` to change the Vertebra
connection settings:

```properties
server.port=8080
vertebra.base-url=http://localhost:3000/api
vertebra.api-key=vbr_demo
```

## Notes

- Make sure the Vertebra JS server is running before starting this sample.
- For the LLM generation demo, see the Python client sample.
