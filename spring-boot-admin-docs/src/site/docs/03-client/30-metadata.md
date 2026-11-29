---
sidebar_position: 30
sidebar_custom_props:
  icon: 'link'
---

# Metadata and Tags

Metadata allows you to attach custom information to your application registration, which can be used for filtering,
grouping, and providing additional context in the Spring Boot Admin UI.

## MetadataContributor

The `MetadataContributor` interface enables you to programmatically add metadata to your application registration:

```java
@FunctionalInterface
public interface MetadataContributor {
    Map<String, String> getMetadata();
}
```

## Built-in Metadata Contributors

### StartupDateMetadataContributor

Automatically adds the application startup timestamp:

```java
public class StartupDateMetadataContributor implements MetadataContributor {

    private final OffsetDateTime timestamp = OffsetDateTime.now();

    @Override
    public Map<String, String> getMetadata() {
        return singletonMap("startup",
                          timestamp.format(DateTimeFormatter.ISO_DATE_TIME));
    }
}
```

This metadata is automatically included and helps the Admin Server detect application restarts.

### CloudFoundryMetadataContributor

For Cloud Foundry deployments, adds CF-specific metadata:

```java
public class CloudFoundryMetadataContributor implements MetadataContributor {

    @Override
    public Map<String, String> getMetadata() {
        if (StringUtils.hasText(cfApplicationProperties.getApplicationId())
                && StringUtils.hasText(cfApplicationProperties.getInstanceIndex())) {
            Map<String, String> map = new HashMap<>();
            map.put("applicationId", cfApplicationProperties.getApplicationId());
            map.put("instanceId", cfApplicationProperties.getInstanceIndex());
            return map;
        }
        return Collections.emptyMap();
    }
}
```

Automatically activated when running on Cloud Foundry.

### CompositeMetadataContributor

Combines multiple metadata contributors:

```java
public class CompositeMetadataContributor implements MetadataContributor {

    private final List<MetadataContributor> delegates;

    public CompositeMetadataContributor(List<MetadataContributor> delegates) {
        this.delegates = delegates;
    }

    @Override
    public Map<String, String> getMetadata() {
        Map<String, String> metadata = new LinkedHashMap<>();
        delegates.forEach(delegate -> metadata.putAll(delegate.getMetadata()));
        return metadata;
    }
}
```

Spring Boot Admin automatically creates a composite contributor from all `MetadataContributor` beans.

## Adding Metadata via Configuration

### Static Metadata

Add static metadata through properties:

```yaml title="application.yml"
spring:
  boot:
    admin:
      client:
        instance:
          metadata:
            team: platform-team
            environment: production
            region: us-east-1
            version: 1.0.0
            support-email: platform@example.com
```

### Dynamic Metadata from Environment

Use property placeholders to inject environment-specific values:

```yaml title="application.yml"
spring:
  boot:
    admin:
      client:
        instance:
          metadata:
            environment: ${APP_ENV:development}
            version: ${APP_VERSION:unknown}
            hostname: ${HOSTNAME:localhost}
            pod-name: ${POD_NAME:}
            namespace: ${NAMESPACE:default}
```

## Custom MetadataContributor

Create custom metadata contributors for dynamic or computed metadata:

```java
import org.springframework.stereotype.Component;
import java.util.HashMap;
import java.util.Map;

@Component
public class CustomMetadataContributor implements MetadataContributor {

    private final Environment environment;
    private final BuildProperties buildProperties;

    public CustomMetadataContributor(Environment environment,
                                    ObjectProvider<BuildProperties> buildProperties) {
        this.environment = environment;
        this.buildProperties = buildProperties.getIfAvailable();
    }

    @Override
    public Map<String, String> getMetadata() {
        Map<String, String> metadata = new HashMap<>();

        // Add build information
        if (buildProperties != null) {
            metadata.put("build.version", buildProperties.getVersion());
            metadata.put("build.time", buildProperties.getTime().toString());
            metadata.put("build.artifact", buildProperties.getArtifact());
        }

        // Add environment information
        metadata.put("spring.profiles", String.join(",",
                                                    environment.getActiveProfiles()));

        // Add JVM information
        metadata.put("java.version", System.getProperty("java.version"));
        metadata.put("java.vendor", System.getProperty("java.vendor"));

        // Add custom business metadata
        metadata.put("feature-flags",
                    environment.getProperty("app.feature-flags", ""));

        return metadata;
    }
}
```

### Kubernetes Metadata

```java
@Component
@ConditionalOnProperty(name = "kubernetes.enabled", havingValue = "true")
public class KubernetesMetadataContributor implements MetadataContributor {

    @Override
    public Map<String, String> getMetadata() {
        Map<String, String> metadata = new HashMap<>();

        // Read from environment variables set by Kubernetes
        metadata.put("k8s.pod", System.getenv("HOSTNAME"));
        metadata.put("k8s.namespace", System.getenv("POD_NAMESPACE"));
        metadata.put("k8s.node", System.getenv("NODE_NAME"));
        metadata.put("k8s.service-account",
                    System.getenv("SERVICE_ACCOUNT"));

        // Add labels as metadata
        String labels = System.getenv("POD_LABELS");
        if (labels != null) {
            metadata.put("k8s.labels", labels);
        }

        return metadata;
    }
}
```

## Tags

Tags are a special type of metadata used for visual markers in the Admin UI. They appear as colored badges in the
application list and instance views.

### Configuring Tags

#### Via Metadata

```yaml title="application.yml"
spring:
  boot:
    admin:
      client:
        instance:
          metadata:
            tags:
              environment: production
              region: us-west-2
              tier: backend
```

#### Via Info Endpoint

`info.*` properties are only exposed when the env info contributor is enabled (`management.info.env.enabled=true`),
which is disabled by default.

```yaml title="application.yml"
management:
  info:
    env:
      enabled: true
info:
  tags:
    environment: production
    region: us-west-2
    tier: backend
```

### Tag Display

Tags appear as colored badges:

- In the applications list view
- In the instance details header
- Can be used for filtering and grouping

### Dynamic Tags

Create tags dynamically based on runtime conditions:

```java
@Component
public class DynamicTagMetadataContributor implements MetadataContributor {

    private final Environment environment;

    public DynamicTagMetadataContributor(Environment environment) {
        this.environment = environment;
    }

    @Override
    public Map<String, String> getMetadata() {
        Map<String, String> metadata = new HashMap<>();

        // Environment tag
        String env = environment.getProperty("spring.profiles.active", "default");
        metadata.put("tags.environment", env);

        // Deployment type
        if (isKubernetes()) {
            metadata.put("tags.platform", "kubernetes");
        } else if (isCloudFoundry()) {
            metadata.put("tags.platform", "cloud-foundry");
        } else {
            metadata.put("tags.platform", "standalone");
        }

        // Health-based tag
        metadata.put("tags.monitoring", "enabled");

        return metadata;
    }

    private boolean isKubernetes() {
        return System.getenv("KUBERNETES_SERVICE_HOST") != null;
    }

    private boolean isCloudFoundry() {
        return System.getenv("VCAP_APPLICATION") != null;
    }
}
```

## Metadata Use Cases

### 1. Security Credentials

Pass credentials for actuator endpoint access:

```yaml title="application.yml"
spring:
  boot:
    admin:
      client:
        instance:
          metadata:
            user.name: ${spring.security.user.name}
            user.password: ${spring.security.user.password}
```

:::warning
Credentials in metadata are masked in the Admin UI but transmitted over the network. Always use HTTPS when transmitting
sensitive data.
:::

### 2. Service Discovery Integration

#### Eureka

```yaml title="application.yml"
eureka:
  instance:
    metadata-map:
      startup: ${random.int}  # Trigger update on restart
      user.name: ${spring.security.user.name}
      user.password: ${spring.security.user.password}
      tags.environment: ${APP_ENV}
```

:::note
`user-name`/`user-password` and `username`/`userpassword` are equivalent to `user.name`/`user.password`. The credentials
are sent to the server as metadata and are visible to anyone who can read the registry or the metadata. The server only
masks values of keys matching its sanitize patterns in its API output.
:::

#### Consul

```yaml title="application.yml"
spring:
  cloud:
    consul:
      discovery:
        metadata:
          user-name: ${spring.security.user.name}  # Note: use dashes, not dots
          user-password: ${spring.security.user.password}
          environment: production
```

:::warning
Consul does not allow dots (`.`) in metadata keys. Use dashes (`-`) instead.
:::

### 3. Grouping Applications

```yaml title="application.yml"
spring:
  boot:
    admin:
      client:
        instance:
          metadata:
            group: Legacy Squad
            squad: backend-team
            cost-center: CC-1234
```

The Admin UI can use the `group` metadata for visual grouping.

### 4. Custom URLs and Paths

The URLs sent to the Admin Server are controlled by the client's instance properties, not by metadata:

```yaml title="application.yml"
spring:
  boot:
    admin:
      client:
        instance:
          service-base-url: https://my-app.example.com
          service-path: /api
          management-base-url: http://internal-app:9090
```

The only URL-related metadata key evaluated by the server is `service-url`, which overrides the service URL:

```yaml title="application.yml"
spring:
  boot:
    admin:
      client:
        instance:
          metadata:
            service-url: https://my-app.example.com
```

:::note
`management.context-path` is only read by the discovery-based `ServiceInstanceConverter` (see Service Discovery), not for
instances registered via the SBA Client.
:::

### 5. Visibility Control

```yaml title="application.yml"
spring:
  boot:
    admin:
      client:
        instance:
          metadata:
            hide-url: true  # Hide service URL in UI
```

## Accessing Metadata in Admin Server

Metadata is available through the instance object:

```java
@Component
public class MetadataProcessor {

    public void processInstance(Instance instance) {
        Map<String, String> metadata = instance.getRegistration().getMetadata();

        String environment = metadata.get("tags.environment");
        String team = metadata.get("team");
        String version = metadata.get("version");

        // Process metadata
        log.info("Instance {} - Environment: {}, Team: {}, Version: {}",
                instance.getRegistration().getName(),
                environment, team, version);
    }
}
```

## Best Practices

1. **Use Meaningful Keys**: Use descriptive, hierarchical keys (e.g., `tags.environment`, `k8s.namespace`)
2. **Avoid Sensitive Data**: Don't include secrets unless necessary; use secure transmission
3. **Keep It Lightweight**: Don't overload metadata with large values
4. **Use Tags for Visuals**: Leverage tags for important visual indicators
5. **Document Metadata**: Maintain documentation of your metadata schema
6. **Use Environment Variables**: Make metadata configurable per environment
7. **Consistent Naming**: Use consistent naming conventions across services
8. **Leverage Existing Info**: Use `/actuator/info` for build and git information

## Metadata Security

### Masked Metadata

The Admin Server masks the values of metadata keys matching the regular expressions configured in
`spring.boot.admin.metadata-keys-to-sanitize` (case-insensitive, matched against the whole key). The defaults are:

- `.*password$`
- `.*secret$`
- `.*key$`
- `.*token$`
- `.*credentials.*`
- `.*vcap_services$`

The masking is applied by the server when serializing its API output; the values are still transmitted to and stored
by the server. Setting the property replaces the defaults.

### Secure Transmission

Always use HTTPS when transmitting sensitive metadata:

```yaml
spring:
  boot:
    admin:
      client:
        url: https://admin-server.example.com  # Use HTTPS
```

## See Also

- [Client Features](./10-client-features.md) - Other client capabilities
- [Registration](./20-registration.md) - Application registration process
- [Service Discovery](./40-service-discovery.md) - Metadata in service discovery
- [Security](../02-server/02-security.md) - Securing metadata transmission
