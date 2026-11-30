---

sidebar_position: 20
sidebar_custom_props:
  icon: 'book'
---

# REST API Reference

Complete HTTP API reference for Spring Boot Admin Server.

## Base URL

Default: `http://localhost:8080`

With custom context path:

```yaml
spring:
  boot:
    admin:
      context-path: /admin
```

Base URL becomes: `http://localhost:8080/admin`

## Content Types

- **Request**: `application/json`
- **Response**: `application/json`
- **Streaming**: `text/event-stream` (Server-Sent Events)

When the UI is installed (for example via `spring-boot-admin-starter-server`), `GET` requests to `/instances/**` and `/applications/**` whose `Accept` header includes `text/html` (or `*/*`, the `curl` default) are forwarded to the UI and return the HTML page. Send `Accept: application/json` to get JSON, as in the examples below. Requests to `/instances/{id}/actuator/**` are not forwarded.

## Authentication

If Spring Security is enabled, all endpoints require authentication:

```bash
curl -u user:password -H 'Accept: application/json' http://localhost:8080/instances
```

Or use token-based authentication as configured in your security setup.

## Instances API

### Register Instance

Register a new instance with the Admin Server.

**Endpoint**: `POST /instances`

**Request Body**:

```json
{
  "name": "my-service",
  "managementUrl": "http://localhost:8081/actuator",
  "healthUrl": "http://localhost:8081/actuator/health",
  "serviceUrl": "http://localhost:8081",
  "metadata": {
    "startup": "2026-02-07T10:00:00Z",
    "tags.environment": "production"
  }
}
```

Metadata is a flat map of strings. Keys prefixed with `tags.` are exposed as instance tags (here: `environment`).

**Response**: `201 Created`

```json
{
  "id": "abc123def456"
}
```

**Headers**:

- `Location`: `http://localhost:8080/instances/abc123def456` (absolute URL)

**Example**:

```bash
curl -X POST http://localhost:8080/instances \
  -H "Content-Type: application/json" \
  -d '{
    "name": "my-service",
    "managementUrl": "http://localhost:8081/actuator",
    "healthUrl": "http://localhost:8081/actuator/health",
    "serviceUrl": "http://localhost:8081"
  }'
```

---

### List All Instances

Get all registered instances.

**Endpoint**: `GET /instances`

**Response**: `200 OK`

```json
[
  {
    "id": "abc123def456",
    "version": 5,
    "registration": {
      "name": "my-service",
      "managementUrl": "http://localhost:8081/actuator",
      "healthUrl": "http://localhost:8081/actuator/health",
      "serviceUrl": "http://localhost:8081",
      "source": "http-api",
      "metadata": {}
    },
    "registered": true,
    "statusInfo": {
      "status": "UP",
      "details": {}
    },
    "statusTimestamp": "2026-02-07T10:05:00Z",
    "info": {},
    "endpoints": [
      {
        "id": "health",
        "url": "http://localhost:8081/actuator/health"
      },
      {
        "id": "metrics",
        "url": "http://localhost:8081/actuator/metrics"
      }
    ],
    "buildVersion": "1.0.0",
    "tags": {
      "environment": "production"
    }
  }
]
```

**Example**:

```bash
curl -H 'Accept: application/json' http://localhost:8080/instances
```

---

### List Instances by Name

Get all instances with a specific name.

**Endpoint**: `GET /instances?name={name}`

**Parameters**:

- `name` (required): Application name

**Response**: `200 OK`

Same as List All Instances, but filtered.

**Example**:

```bash
curl -H 'Accept: application/json' 'http://localhost:8080/instances?name=my-service'
```

---

### Get Single Instance

Get details of a specific instance.

**Endpoint**: `GET /instances/{id}`

**Parameters**:

- `id` (path): Instance ID

**Response**: `200 OK`

```json
{
  "id": "abc123def456",
  "version": 5,
  "registration": {
    "name": "my-service",
    "managementUrl": "http://localhost:8081/actuator",
    "healthUrl": "http://localhost:8081/actuator/health",
    "serviceUrl": "http://localhost:8081"
  },
  "registered": true,
  "statusInfo": {
    "status": "UP"
  },
  "endpoints": [...]
}
```

**Example**:

```bash
curl -H 'Accept: application/json' http://localhost:8080/instances/abc123def456
```

---

### Deregister Instance

Remove an instance from the registry.

**Endpoint**: `DELETE /instances/{id}`

**Parameters**:

- `id` (path): Instance ID

**Response**: `204 No Content`, or `404 Not Found` if the instance doesn't exist.

**Example**:

```bash
curl -X DELETE http://localhost:8080/instances/abc123def456
```

---

### Instance Event Stream

Subscribe to real-time instance events via Server-Sent Events.

**Endpoint**: `GET /instances/events`

The response depends on the `Accept` header:

- `Accept: text/event-stream`: `200 OK`, streaming (`Content-Type: text/event-stream`)
- `Accept: application/json`: `200 OK`, a JSON array containing all events (no streaming)

**Streaming Response** (`text/event-stream`):

**Event Format**:

```
data:{"instance":"abc123","version":0,"type":"REGISTERED","timestamp":"2026-02-07T10:00:00Z","registration":{...}}

data:{"instance":"abc123","version":1,"type":"STATUS_CHANGED","timestamp":"2026-02-07T10:00:05Z","statusInfo":{"status":"UP"}}

data:{"instance":"abc123","version":2,"type":"ENDPOINTS_DETECTED","timestamp":"2026-02-07T10:00:06Z","endpoints":[...]}
```

**Example**:

```bash
curl -N -H "Accept: text/event-stream" http://localhost:8080/instances/events
```

**Example (JSON array of all events)**:

```bash
curl -H "Accept: application/json" http://localhost:8080/instances/events
```

**JavaScript Client**:

```javascript
const eventSource = new EventSource('http://localhost:8080/instances/events');

eventSource.onmessage = (event) => {
  const instanceEvent = JSON.parse(event.data);
  console.log('Event:', instanceEvent.type, 'for', instanceEvent.instance);
};
```

**Heartbeat**: Ping comments sent every 10 seconds to keep connection alive.

---

### Instance Stream (Single Instance)

Subscribe to updates of a specific instance.

**Endpoint**: `GET /instances/{id}` with `Accept: text/event-stream`

**Parameters**:

- `id` (path): Instance ID

**Response**: Server-Sent Events stream. Each event contains the current `Instance` object, emitted whenever an event
for this instance occurs.

**Example**:

```bash
curl -N -H "Accept: text/event-stream" http://localhost:8080/instances/abc123def456
```

---

## Applications API

Applications represent logical groups of instances with the same name.

### List All Applications

Get all applications (grouped instances).

**Endpoint**: `GET /applications`

**Response**: `200 OK`

```json
[
  {
    "name": "my-service",
    "buildVersion": "1.0.0",
    "status": "UP",
    "instances": [
      {
        "id": "abc123",
        "healthUrl": "http://instance1:8081/actuator/health",
        "statusInfo": {"status": "UP"}
      },
      {
        "id": "def456",
        "healthUrl": "http://instance2:8081/actuator/health",
        "statusInfo": {"status": "UP"}
      }
    ]
  }
]
```

**Example**:

```bash
curl -H 'Accept: application/json' http://localhost:8080/applications
```

---

### Get Single Application

Get details of a specific application.

**Endpoint**: `GET /applications/{name}`

**Parameters**:

- `name` (path): Application name

**Response**: `200 OK`

```json
{
  "name": "my-service",
  "buildVersion": "1.0.0",
  "status": "UP",
  "instances": [...]
}
```

**Response**: `404 Not Found` if application doesn't exist.

**Example**:

```bash
curl -H 'Accept: application/json' http://localhost:8080/applications/my-service
```

---

### Application Event Stream

Subscribe to application-level updates.

**Endpoint**: `GET /applications` with `Accept: text/event-stream`

**Response**: `200 OK` (streaming)

**Content-Type**: `text/event-stream`

**Example**:

```bash
curl -N -H "Accept: text/event-stream" http://localhost:8080/applications
```

---

### Refresh Applications

Trigger manual refresh of all instances from service discovery.

**Endpoint**: `POST /applications`

**Response**: `200 OK`

**Example**:

```bash
curl -X POST http://localhost:8080/applications
```

**Use Case**: Force refresh when using service discovery (Eureka, Consul, etc.)

---

### Delete Application

Deregister all instances of an application.

**Endpoint**: `DELETE /applications/{name}`

**Parameters**:

- `name` (path): Application name

**Response**: `204 No Content`, or `404 Not Found` if the application doesn't exist.

**Example**:

```bash
curl -X DELETE http://localhost:8080/applications/my-service
```

---

## Instance Actuator Proxy

Admin Server proxies requests to instance actuator endpoints.

### General Pattern

**Endpoint**: `GET /instances/{id}/actuator/{endpoint}`

**Parameters**:

- `id` (path): Instance ID
- `endpoint` (path): Actuator endpoint name

**Response**: Proxied response from instance

**Examples**:

```bash
# Get health
curl http://localhost:8080/instances/abc123/actuator/health

# Get metrics
curl http://localhost:8080/instances/abc123/actuator/metrics

# Get specific metric
curl http://localhost:8080/instances/abc123/actuator/metrics/jvm.memory.used

# Get environment
curl http://localhost:8080/instances/abc123/actuator/env

# Get loggers
curl http://localhost:8080/instances/abc123/actuator/loggers
```

### Common Endpoints

| Endpoint                   | Description            |
|----------------------------|------------------------|
| `/actuator/health`         | Health status          |
| `/actuator/info`           | Build and app info     |
| `/actuator/metrics`        | Metrics list           |
| `/actuator/metrics/{name}` | Specific metric        |
| `/actuator/env`            | Environment properties |
| `/actuator/loggers`        | Logger configuration   |
| `/actuator/loggers/{name}` | Specific logger        |
| `/actuator/httpexchanges`  | HTTP exchanges         |
| `/actuator/threaddump`     | Thread dump            |
| `/actuator/heapdump`       | Heap dump (binary)     |
| `/actuator/jolokia`        | JMX via Jolokia        |

### Modify Logger Level

**Endpoint**: `POST /instances/{id}/actuator/loggers/{name}`

**Request Body**:

```json
{
  "configuredLevel": "DEBUG"
}
```

**Example**:

```bash
curl -X POST http://localhost:8080/instances/abc123/actuator/loggers/com.example \
  -H "Content-Type: application/json" \
  -d '{"configuredLevel":"DEBUG"}'
```

---

## Instance Operations

### Restart Instance

Restart a Spring Boot application (requires `spring-cloud-context` on the client and `management.endpoint.restart.enabled=true`).

**Endpoint**: `POST /instances/{id}/actuator/restart`

**Response**: `200 OK`

**Example**:

```bash
curl -X POST http://localhost:8080/instances/abc123/actuator/restart
```

:::warning Dangerous Operation
This will restart the application. Ensure the restart endpoint is properly secured.
:::

---

### Shutdown Instance

Gracefully shutdown a Spring Boot application. The shutdown endpoint must be exposed and its access enabled, because
Spring Boot 4 defaults to no access: set `management.endpoint.shutdown.access=unrestricted` (or
`management.endpoint.shutdown.enabled=true`) on the client.

**Endpoint**: `POST /instances/{id}/actuator/shutdown`

**Response**: `200 OK`

```json
{
  "message": "Shutting down, bye..."
}
```

**Example**:

```bash
curl -X POST http://localhost:8080/instances/abc123/actuator/shutdown
```

:::warning Dangerous Operation
This will shut down the application. Ensure the shutdown endpoint is properly secured and consider it carefully in
production.
:::

---

## Error Responses

### 400 Bad Request

Invalid request body or parameters. Spring Boot Admin defines no custom error body; the response is the standard Spring
Boot error response.

### 404 Not Found

Instance or application not found. The response has an empty body.

### 500 Internal Server Error

Server error. The response is the standard Spring Boot error response.

## CORS Support

Spring Boot Admin has no dedicated CORS properties. Configure CORS with a standard Spring `CorsConfigurationSource`
or `WebMvcConfigurer` bean (see the [FAQ](/faq)).

## Rate Limiting

No built-in rate limiting. Use reverse proxy (nginx, API gateway) for rate limiting if needed.

## Pagination

Instance and application lists are not paginated. For large deployments, consider filtering by name or using service
discovery-based filtering.

## Caching

Responses are not cached by default. Add caching headers via reverse proxy if needed.

## WebSocket Support

Not supported. Use Server-Sent Events (SSE) for real-time updates.

## API Clients

### Java

```java
RestTemplate restTemplate = new RestTemplate();

// Register instance
Registration registration = Registration.create("my-service", "http://localhost:8081/actuator/health")
		.managementUrl("http://localhost:8081/actuator")
		.serviceUrl("http://localhost:8081")
		.build();

ResponseEntity<Map> response = restTemplate.postForEntity(
		"http://localhost:8080/instances",
		registration,
		Map.class
);

String instanceId = (String) response.getBody().get("id");
```

### JavaScript/TypeScript

```javascript
// Register instance
const registration = {
  name: 'my-service',
  managementUrl: 'http://localhost:8081/actuator',
  healthUrl: 'http://localhost:8081/actuator/health',
  serviceUrl: 'http://localhost:8081'
};

const response = await fetch('http://localhost:8080/instances', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(registration)
});

const { id } = await response.json();
console.log('Instance ID:', id);
```

### Python

```python
import requests

# Register instance
registration = {
    "name": "my-service",
    "managementUrl": "http://localhost:8081/actuator",
    "healthUrl": "http://localhost:8081/actuator/health",
    "serviceUrl": "http://localhost:8081"
}

response = requests.post(
    "http://localhost:8080/instances",
    json=registration
)

instance_id = response.json()["id"]
print(f"Instance ID: {instance_id}")
```

## See Also

- [Event Types](./10-event-types.md)
- [Server Configuration](../02-server/01-server.mdx)
- [Client Registration](../03-client/20-registration.md)
- [Security](../05-security/)
