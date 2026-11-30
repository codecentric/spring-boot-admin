---

sidebar_position: 4
sidebar_custom_props:
  icon: 'wrench'
---

# Custom Endpoint Detection

Customize how Spring Boot Admin Server discovers actuator endpoints from registered instances.

## Overview

When a client registers, the Admin Server detects available actuator endpoints. This detection uses strategies that can
be customized:

1. **QueryIndexEndpointStrategy** (default) - Queries `/actuator` index for links
2. **ProbeEndpointsStrategy** - Probes individual endpoints with OPTIONS requests
3. **ChainingStrategy** - Combines multiple strategies with fallback

```mermaid
graph TD
    A["Client Registers<br/>POST /instances<br/>{managementUrl: 'http://client:8080/actuator'}"] --> B[EndpointDetector]
    B --> C["1. QueryIndexEndpointStrategy<br/>GET /actuator → Read _links"]
    B --> D["2. Fallback ProbeEndpointsStrategy<br/>OPTIONS /actuator/health → 200 OK<br/>OPTIONS /actuator/metrics → 200 OK<br/>OPTIONS /actuator/info → 200 OK"]
    C --> E["Instance.endpoints updated<br/>{health, info, metrics, env, loggers, ...}"]
    D --> E
```

---

## Default Behavior

By default, Admin Server uses a **ChainingStrategy** that:

1. First tries **QueryIndexEndpointStrategy** (actuator index at the management URL)
2. Falls back to **ProbeEndpointsStrategy** (if the index query yields no endpoints)

The strategy is not a bean of its own. `AdminServerAutoConfiguration` builds the chain inline inside the `EndpointDetector` bean:

**AdminServerAutoConfiguration.java**:

```java
@Bean
@ConditionalOnMissingBean
public EndpointDetector endpointDetector(InstanceRepository instanceRepository,
        InstanceWebClient.Builder instanceWebClientBuilder) {
    InstanceWebClient instanceWebClient = instanceWebClientBuilder.build();
    ChainingStrategy strategy = new ChainingStrategy(
        new QueryIndexEndpointStrategy(instanceWebClient, new ApiMediaTypeHandler()),
        new ProbeEndpointsStrategy(instanceWebClient, this.adminServerProperties.getProbedEndpoints()));
    return new EndpointDetector(instanceRepository, strategy);
}
```

To use a different strategy, define your own `EndpointDetector` bean (the auto-configured one backs off via `@ConditionalOnMissingBean`). A bean of type `EndpointDetectionStrategy` alone is **not** picked up. `InstanceWebClient` itself is not a bean, inject `InstanceWebClient.Builder` and call `build()`; `ApiMediaTypeHandler` is not a bean either, create it with `new`.

---

## QueryIndexEndpointStrategy

Queries the actuator index at the instance's management URL (usually `/actuator`) to discover endpoints.

The query is skipped (the next strategy is used) if the instance has no `managementUrl` or if `managementUrl` equals `serviceUrl`. It also yields no endpoints, and the chain falls back, when the response is not 2xx, has a content type that is not an actuator/JSON media type, contains no usable links, or has a malformed body. Transport errors (e.g. connection refused, timeout) are **not** swallowed: they propagate and the chain does not fall back to probing for that detection run.

### How It Works

**Request**:

```http
GET /actuator HTTP/1.1
Accept: application/vnd.spring-boot.actuator.v3+json
```

**Response**:

```json
{
  "_links": {
    "self": {
      "href": "http://localhost:8080/actuator",
      "templated": false
    },
    "health": {
      "href": "http://localhost:8080/actuator/health",
      "templated": false
    },
    "info": {
      "href": "http://localhost:8080/actuator/info",
      "templated": false
    },
    "metrics": {
      "href": "http://localhost:8080/actuator/metrics/{requiredMetricName}",
      "templated": true
    }
  }
}
```

**Extracted Endpoints**:

- `health` → `http://localhost:8080/actuator/health`
- `info` → `http://localhost:8080/actuator/info`
- `metrics` is **excluded** (templated)

### Use Only QueryIndexEndpointStrategy

```java
package com.example.admin;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import de.codecentric.boot.admin.server.domain.entities.InstanceRepository;
import de.codecentric.boot.admin.server.services.ApiMediaTypeHandler;
import de.codecentric.boot.admin.server.services.EndpointDetector;
import de.codecentric.boot.admin.server.services.endpoints.QueryIndexEndpointStrategy;
import de.codecentric.boot.admin.server.web.client.InstanceWebClient;

@Configuration
public class EndpointDetectionConfig {

    @Bean
    public EndpointDetector endpointDetector(
            InstanceRepository instanceRepository,
            InstanceWebClient.Builder instanceWebClientBuilder) {

        InstanceWebClient instanceWebClient = instanceWebClientBuilder.build();
        return new EndpointDetector(instanceRepository,
            new QueryIndexEndpointStrategy(instanceWebClient, new ApiMediaTypeHandler()));
    }
}
```

**When to use**:

- All clients are Spring Boot 2.x or newer
- `/actuator` index is available on all clients
- Want fastest detection

---

## ProbeEndpointsStrategy

Probes individual endpoints using HTTP OPTIONS requests.

### How It Works

For each endpoint in the probed list:

```http
OPTIONS /actuator/health HTTP/1.1
```

If response is `2xx`, the endpoint is considered available.

### Configuration

**application.yml**:

```yaml
spring:
  boot:
    admin:
      probed-endpoints:
        - health
        - info
        - metrics
        - env
        - loggers
        - logfile
        - threaddump
        - heapdump
```

### Custom Endpoint Paths

If endpoint ID differs from path, use `id:path` syntax:

```yaml
spring:
  boot:
    admin:
      probed-endpoints:
        - health:ping        # Endpoint ID "health" at path "/actuator/ping"
        - metrics:stats      # Endpoint ID "metrics" at path "/actuator/stats"
        - custom:my-custom   # Endpoint ID "custom" at path "/actuator/my-custom"
```

### Use Only ProbeEndpointsStrategy

```java
package com.example.admin;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import de.codecentric.boot.admin.server.config.AdminServerProperties;
import de.codecentric.boot.admin.server.domain.entities.InstanceRepository;
import de.codecentric.boot.admin.server.services.EndpointDetector;
import de.codecentric.boot.admin.server.services.endpoints.ProbeEndpointsStrategy;
import de.codecentric.boot.admin.server.web.client.InstanceWebClient;

@Configuration
public class EndpointDetectionConfig {

    @Bean
    public EndpointDetector endpointDetector(
            InstanceRepository instanceRepository,
            InstanceWebClient.Builder instanceWebClientBuilder,
            AdminServerProperties properties) {

        InstanceWebClient instanceWebClient = instanceWebClientBuilder.build();
        return new EndpointDetector(instanceRepository,
            new ProbeEndpointsStrategy(instanceWebClient, properties.getProbedEndpoints()));
    }
}
```

**When to use**:

- Supporting Spring Boot 1.x applications
- Actuator index is disabled/unavailable
- Need to detect specific custom endpoints

---

## ChainingStrategy

Combines multiple strategies with fallback.

### How It Works

Tries strategies in order until one succeeds:

```java
ChainingStrategy(
    new QueryIndexEndpointStrategy(...),  // Try first
    new ProbeEndpointsStrategy(...)       // Fallback
)
```

If a strategy returns empty, the next strategy is tried.

### Custom Chaining

```java
package com.example.admin;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import de.codecentric.boot.admin.server.config.AdminServerProperties;
import de.codecentric.boot.admin.server.domain.entities.InstanceRepository;
import de.codecentric.boot.admin.server.services.ApiMediaTypeHandler;
import de.codecentric.boot.admin.server.services.EndpointDetector;
import de.codecentric.boot.admin.server.services.endpoints.ChainingStrategy;
import de.codecentric.boot.admin.server.services.endpoints.ProbeEndpointsStrategy;
import de.codecentric.boot.admin.server.services.endpoints.QueryIndexEndpointStrategy;
import de.codecentric.boot.admin.server.web.client.InstanceWebClient;

@Configuration
public class EndpointDetectionConfig {

    @Bean
    public EndpointDetector endpointDetector(
            InstanceRepository instanceRepository,
            InstanceWebClient.Builder instanceWebClientBuilder,
            AdminServerProperties properties) {

        InstanceWebClient instanceWebClient = instanceWebClientBuilder.build();
        ChainingStrategy strategy = new ChainingStrategy(
            new QueryIndexEndpointStrategy(instanceWebClient, new ApiMediaTypeHandler()),
            new ProbeEndpointsStrategy(instanceWebClient, properties.getProbedEndpoints()),
            new CustomEndpointStrategy()
        );
        return new EndpointDetector(instanceRepository, strategy);
    }
}
```

---

## Custom EndpointDetectionStrategy

Implement `EndpointDetectionStrategy` interface for custom detection logic.

### Interface

```java
package de.codecentric.boot.admin.server.services.endpoints;

import reactor.core.publisher.Mono;

import de.codecentric.boot.admin.server.domain.entities.Instance;
import de.codecentric.boot.admin.server.domain.values.Endpoints;

public interface EndpointDetectionStrategy {

    Mono<Endpoints> detectEndpoints(Instance instance);

}
```

### Example: Static Endpoint Strategy

Define endpoints based on metadata:

```java
package com.example.admin;

import java.util.Arrays;
import java.util.List;

import reactor.core.publisher.Mono;

import de.codecentric.boot.admin.server.domain.entities.Instance;
import de.codecentric.boot.admin.server.domain.values.Endpoint;
import de.codecentric.boot.admin.server.domain.values.Endpoints;
import de.codecentric.boot.admin.server.services.endpoints.EndpointDetectionStrategy;

public class MetadataEndpointStrategy implements EndpointDetectionStrategy {

    @Override
    public Mono<Endpoints> detectEndpoints(Instance instance) {
        String managementUrl = instance.getRegistration().getManagementUrl();
        if (managementUrl == null) {
            return Mono.empty();
        }

        // Read endpoints from metadata
        String endpointList = instance.getRegistration()
            .getMetadata()
            .get("endpoints");

        if (endpointList == null || endpointList.isBlank()) {
            return Mono.empty();
        }

        // Parse comma-separated endpoint IDs
        List<Endpoint> endpoints = Arrays.stream(endpointList.split(","))
            .map(String::trim)
            .map(id -> Endpoint.of(id, managementUrl + "/" + id))
            .toList();

        return Mono.just(Endpoints.of(endpoints));
    }
}
```

**Client Configuration**:

```yaml
spring:
  boot:
    admin:
      client:
        instance:
          metadata:
            endpoints: health,info,metrics,env
```

**Server Configuration**:

```java
@Bean
public EndpointDetector endpointDetector(InstanceRepository instanceRepository,
        InstanceWebClient.Builder instanceWebClientBuilder) {
    InstanceWebClient instanceWebClient = instanceWebClientBuilder.build();
    return new EndpointDetector(instanceRepository, new ChainingStrategy(
        new MetadataEndpointStrategy(),
        new QueryIndexEndpointStrategy(instanceWebClient, new ApiMediaTypeHandler())
    ));
}
```

### Example: Service-Specific Endpoints

Different endpoint detection based on service name:

```java
package com.example.admin;

import java.util.List;
import java.util.Map;

import reactor.core.publisher.Mono;

import de.codecentric.boot.admin.server.domain.entities.Instance;
import de.codecentric.boot.admin.server.domain.values.Endpoint;
import de.codecentric.boot.admin.server.domain.values.Endpoints;
import de.codecentric.boot.admin.server.services.endpoints.EndpointDetectionStrategy;

public class ServiceSpecificEndpointStrategy implements EndpointDetectionStrategy {

    private final Map<String, List<String>> serviceEndpoints;

    public ServiceSpecificEndpointStrategy() {
        this.serviceEndpoints = Map.of(
            "payment-service", List.of("health", "info", "metrics", "payments"),
            "user-service", List.of("health", "info", "metrics", "users"),
            "legacy-service", List.of("health", "info")  // Limited endpoints
        );
    }

    @Override
    public Mono<Endpoints> detectEndpoints(Instance instance) {
        String serviceName = instance.getRegistration().getName();
        String managementUrl = instance.getRegistration().getManagementUrl();

        if (managementUrl == null) {
            return Mono.empty();
        }

        List<String> endpointIds = serviceEndpoints.get(serviceName);
        if (endpointIds == null) {
            return Mono.empty();  // Fall back to next strategy
        }

        List<Endpoint> endpoints = endpointIds.stream()
            .map(id -> Endpoint.of(id, managementUrl + "/" + id))
            .toList();

        return Mono.just(Endpoints.of(endpoints));
    }
}
```

### Example: Database-Driven Endpoints

Load endpoint configuration from database:

```java
package com.example.admin;

import java.util.List;

import reactor.core.publisher.Mono;

import de.codecentric.boot.admin.server.domain.entities.Instance;
import de.codecentric.boot.admin.server.domain.values.Endpoint;
import de.codecentric.boot.admin.server.domain.values.Endpoints;
import de.codecentric.boot.admin.server.services.endpoints.EndpointDetectionStrategy;

public class DatabaseEndpointStrategy implements EndpointDetectionStrategy {

    private final EndpointConfigRepository endpointConfigRepository;

    public DatabaseEndpointStrategy(EndpointConfigRepository repository) {
        this.endpointConfigRepository = repository;
    }

    @Override
    public Mono<Endpoints> detectEndpoints(Instance instance) {
        String serviceName = instance.getRegistration().getName();
        String managementUrl = instance.getRegistration().getManagementUrl();

        if (managementUrl == null) {
            return Mono.empty();
        }

        return endpointConfigRepository.findByServiceName(serviceName)
            .map(config -> {
                List<Endpoint> endpoints = config.getEndpointIds().stream()
                    .map(id -> Endpoint.of(id, managementUrl + "/" + id))
                    .toList();
                return Endpoints.of(endpoints);
            })
            .switchIfEmpty(Mono.empty());
    }
}

@Repository
interface EndpointConfigRepository extends ReactiveMongoRepository<EndpointConfig, String> {
    Mono<EndpointConfig> findByServiceName(String serviceName);
}

@Document
class EndpointConfig {
    private String serviceName;
    private List<String> endpointIds;
    // getters/setters
}
```

### Example: HTTP-Based Discovery

Fetch endpoints from custom discovery endpoint:

```java
package com.example.admin;

import java.util.List;

import reactor.core.publisher.Mono;
import org.springframework.web.reactive.function.client.WebClient;

import de.codecentric.boot.admin.server.domain.entities.Instance;
import de.codecentric.boot.admin.server.domain.values.Endpoint;
import de.codecentric.boot.admin.server.domain.values.Endpoints;
import de.codecentric.boot.admin.server.services.endpoints.EndpointDetectionStrategy;

public class DiscoveryServiceEndpointStrategy implements EndpointDetectionStrategy {

    private final WebClient webClient;

    public DiscoveryServiceEndpointStrategy(WebClient.Builder webClientBuilder) {
        this.webClient = webClientBuilder.baseUrl("http://discovery-service").build();
    }

    @Override
    public Mono<Endpoints> detectEndpoints(Instance instance) {
        String serviceName = instance.getRegistration().getName();
        String managementUrl = instance.getRegistration().getManagementUrl();

        if (managementUrl == null) {
            return Mono.empty();
        }

        return webClient.get()
            .uri("/services/{name}/endpoints", serviceName)
            .retrieve()
            .bodyToFlux(String.class)
            .collectList()
            .map(endpointIds -> {
                List<Endpoint> endpoints = endpointIds.stream()
                    .map(id -> Endpoint.of(id, managementUrl + "/" + id))
                    .toList();
                return Endpoints.of(endpoints);
            })
            .onErrorResume(e -> Mono.empty());
    }
}
```

---

## Endpoint Detection Lifecycle

### When Detection Occurs

Endpoint detection is triggered by the `EndpointDetectionTrigger`, which listens for:

1. `InstanceStatusChangedEvent`
2. `InstanceRegistrationUpdatedEvent`

Detection is not run on `InstanceRegisteredEvent` itself (a freshly registered instance is detected once its status changes), not lazily when endpoints are accessed, and not periodically. A failed detection is not retried until the next of those events; you can trigger it manually:

### Trigger Manual Detection

```java
@Autowired
private EndpointDetector endpointDetector;

public void refreshEndpoints(InstanceId instanceId) {
    endpointDetector.detectEndpoints(instanceId).subscribe();
}
```

---

## Debugging Endpoint Detection

### Enable Debug Logging

```yaml
logging:
  level:
    de.codecentric.boot.admin.server.services.EndpointDetector: DEBUG
    de.codecentric.boot.admin.server.services.endpoints: DEBUG
```

**Log Output**:

```
DEBUG EndpointDetector - Detect endpoints for Instance{id=abc123}
DEBUG QueryIndexEndpointStrategy - Querying actuator-index for instance abc123 on 'http://client:8080/actuator' successful.
DEBUG EndpointDetector - Detected endpoints: [health, info, metrics, env]
```

### Check Detected Endpoints

**API**:

```bash
curl -H 'Accept: application/json' http://admin-server:8080/instances/{id} | jq '.endpoints'
```

**Response**:

```json
[
  {
    "id": "health",
    "url": "http://localhost:8080/actuator/health"
  },
  {
    "id": "info",
    "url": "http://localhost:8080/actuator/info"
  },
  {
    "id": "metrics",
    "url": "http://localhost:8080/actuator/metrics"
  }
]
```

---

## Advanced Scenarios

### Scenario 1: Legacy Spring Boot 1.x Support

**Configuration**:

```yaml
spring:
  boot:
    admin:
      probed-endpoints:
        # Spring Boot 1.x endpoints
        - health
        - info
        - metrics
        - env
        - httptrace:trace
        - threaddump:dump
```

**Strategy**:

```java
@Bean
public EndpointDetector endpointDetector(
        InstanceRepository instanceRepository,
        InstanceWebClient.Builder instanceWebClientBuilder,
        AdminServerProperties properties) {

    // Only use probing for legacy apps
    return new EndpointDetector(instanceRepository,
        new ProbeEndpointsStrategy(instanceWebClientBuilder.build(), properties.getProbedEndpoints()));
}
```

### Scenario 2: Mixed Spring Boot Versions

**Strategy**:

```java
@Bean
public EndpointDetector endpointDetector(
        InstanceRepository instanceRepository,
        InstanceWebClient.Builder instanceWebClientBuilder,
        AdminServerProperties properties) {

    InstanceWebClient instanceWebClient = instanceWebClientBuilder.build();
    return new EndpointDetector(instanceRepository, new ChainingStrategy(
        // Try modern Spring Boot 2.x+ first
        new QueryIndexEndpointStrategy(instanceWebClient, new ApiMediaTypeHandler()),
        // Fall back to probing for legacy apps
        new ProbeEndpointsStrategy(instanceWebClient, properties.getProbedEndpoints())
    ));
}
```

### Scenario 3: Custom Actuator Path

**Client** (custom actuator base path):

```yaml
management:
  endpoints:
    web:
      base-path: /management  # Not /actuator
```

No custom strategy is needed for this. The client registers a `managementUrl` that already includes the configured base
path, and `QueryIndexEndpointStrategy` queries exactly that URL, so the default chain detects the endpoints as usual.

### Scenario 4: Conditional Detection Based on Metadata

The `spring-boot-version` metadata key is not set by the client or the server. Supply it yourself, e.g. with
`spring.boot.admin.client.instance.metadata.spring-boot-version`.

```java
public class ConditionalEndpointStrategy implements EndpointDetectionStrategy {

    private final QueryIndexEndpointStrategy queryStrategy;
    private final ProbeEndpointsStrategy probeStrategy;

    @Override
    public Mono<Endpoints> detectEndpoints(Instance instance) {
        String version = instance.getRegistration()
            .getMetadata()
            .get("spring-boot-version");

        if (version != null && version.startsWith("1.")) {
            // Use probing for Spring Boot 1.x
            return probeStrategy.detectEndpoints(instance);
        } else {
            // Use index query for Spring Boot 2.x+
            return queryStrategy.detectEndpoints(instance);
        }
    }
}
```

---

## Performance Considerations

### QueryIndexEndpointStrategy

**Pros**:

- Single HTTP request
- Fast detection
- Accurate (no false positives)

**Cons**:

- Requires Spring Boot 2.x+
- Requires `/actuator` index enabled

### ProbeEndpointsStrategy

**Pros**:

- Works with any Spring Boot version
- Detects custom endpoints

**Cons**:

- Multiple HTTP requests (one per endpoint)
- Slower detection
- Potential false positives if OPTIONS not supported

### Optimization

Limit probed endpoints to essentials:

```yaml
spring:
  boot:
    admin:
      probed-endpoints:
        - health
        - info
        - metrics
        # Remove rarely-used endpoints
```

---

## Troubleshooting

### Issue: No endpoints detected

**Cause**: Detection strategy failing.

**Debug**:

```yaml
logging:
  level:
    de.codecentric.boot.admin.server.services.endpoints: DEBUG
```

**Check**:

1. `managementUrl` is set
2. Instance is reachable
3. Actuator endpoints are exposed

### Issue: Wrong endpoints detected

**Cause**: Probing detecting endpoints that don't exist.

**Solution**: Use `QueryIndexEndpointStrategy` only:

```java
@Bean
public EndpointDetector endpointDetector(
        InstanceRepository instanceRepository,
        InstanceWebClient.Builder instanceWebClientBuilder) {
    return new EndpointDetector(instanceRepository,
        new QueryIndexEndpointStrategy(instanceWebClientBuilder.build(), new ApiMediaTypeHandler()));
}
```

### Issue: Custom endpoints not detected

**Cause**: Custom endpoints not in probed list or not in actuator index.

**Solution**: Add to probed endpoints:

```yaml
spring:
  boot:
    admin:
      probed-endpoints:
        - health
        - info
        - my-custom-endpoint
```

Or create custom strategy.

---

## See Also

- [Server Configuration](../../02-server/01-server.mdx)
- [Spring Boot Actuator Endpoints](https://docs.spring.io/spring-boot/reference/actuator/endpoints.html)

---

## Complete Example

```java
package com.example.admin;

import java.util.Arrays;
import java.util.List;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import reactor.core.publisher.Mono;

import de.codecentric.boot.admin.server.config.AdminServerProperties;
import de.codecentric.boot.admin.server.domain.entities.Instance;
import de.codecentric.boot.admin.server.domain.entities.InstanceRepository;
import de.codecentric.boot.admin.server.domain.values.Endpoint;
import de.codecentric.boot.admin.server.domain.values.Endpoints;
import de.codecentric.boot.admin.server.services.ApiMediaTypeHandler;
import de.codecentric.boot.admin.server.services.EndpointDetector;
import de.codecentric.boot.admin.server.services.endpoints.ChainingStrategy;
import de.codecentric.boot.admin.server.services.endpoints.EndpointDetectionStrategy;
import de.codecentric.boot.admin.server.services.endpoints.ProbeEndpointsStrategy;
import de.codecentric.boot.admin.server.services.endpoints.QueryIndexEndpointStrategy;
import de.codecentric.boot.admin.server.web.client.InstanceWebClient;

@Configuration
public class EndpointDetectionConfig {

    @Bean
    public EndpointDetector endpointDetector(
            InstanceRepository instanceRepository,
            InstanceWebClient.Builder instanceWebClientBuilder,
            AdminServerProperties properties) {

        InstanceWebClient instanceWebClient = instanceWebClientBuilder.build();
        return new EndpointDetector(instanceRepository, new ChainingStrategy(
            // 1. Try metadata-based detection
            new MetadataEndpointStrategy(),
            // 2. Try standard actuator index query
            new QueryIndexEndpointStrategy(instanceWebClient, new ApiMediaTypeHandler()),
            // 3. Fall back to probing
            new ProbeEndpointsStrategy(instanceWebClient, properties.getProbedEndpoints())
        ));
    }

    /**
     * Detect endpoints from instance metadata
     */
    static class MetadataEndpointStrategy implements EndpointDetectionStrategy {

        @Override
        public Mono<Endpoints> detectEndpoints(Instance instance) {
            String managementUrl = instance.getRegistration().getManagementUrl();
            if (managementUrl == null) {
                return Mono.empty();
            }

            String endpointList = instance.getRegistration()
                .getMetadata()
                .get("endpoints");

            if (endpointList == null || endpointList.isBlank()) {
                return Mono.empty();
            }

            List<Endpoint> endpoints = Arrays.stream(endpointList.split(","))
                .map(String::trim)
                .map(id -> Endpoint.of(id, managementUrl + "/" + id))
                .toList();

            return Mono.just(Endpoints.of(endpoints));
        }
    }
}
```

**Client Configuration** (optional metadata):

```yaml
spring:
  boot:
    admin:
      client:
        instance:
          metadata:
            endpoints: health,info,metrics,custom
```
