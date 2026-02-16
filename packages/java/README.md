# Vertebra Java SDK

Java client for the Vertebra workflow engine API with Spring Boot auto-configuration.

## Installation

```xml
<dependency>
    <groupId>io.vertebra</groupId>
    <artifactId>vertebra-java</artifactId>
    <version>0.1.0</version>
</dependency>
```

## Usage

```java
import io.vertebra.client.VertebraClient;
import io.vertebra.model.*;

var client = new VertebraClient("http://localhost:3000/api", "vbr_demo");

// Health check
HealthCheckResponse health = client.healthCheck();

// Workflow CRUD
WorkflowResource workflow = client.createWorkflow("My Workflow", "Description", wdlJson, "user-1");
PaginatedList<WorkflowResource> list = client.listWorkflows("user-1", null, null);
client.updateWorkflow(workflow.getId(), null, null, null, WorkflowStatus.ACTIVE);

// Execute
ExecutionResource execution = client.executeWorkflow(workflow.getId(), triggerData, "user-1");
GetExecutionResponse detail = client.getExecution(execution.getId());

// Permissions
client.grantPermission(workflow.getId(), "alice", "execute", "user-1");
client.revokePermission(workflow.getId(), "alice", "execute");
```

## Spring Boot Auto-Configuration

Add to `application.properties`:

```properties
vertebra.base-url=http://localhost:3000/api
vertebra.api-key=vbr_demo
```

Then inject `VertebraClient` directly:

```java
@RestController
public class MyController {
    private final VertebraClient client;

    public MyController(VertebraClient client) {
        this.client = client;
    }
}
```

## Error Handling

```java
try {
    client.getWorkflow("nonexistent");
} catch (VertebraApiException e) {
    System.out.printf("Status: %d, Code: %s, Message: %s%n",
        e.getStatusCode(), e.getCode(), e.getMessage());
} catch (VertebraConnectionException e) {
    System.out.println("Connection failed: " + e.getMessage());
}
```

## Requirements

- Java 17+
- Maven 3.8+

## See Also

- [Java Spring Boot sample](../../samples/java-spring-boot/) for a complete tutorial
