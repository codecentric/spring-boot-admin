---

sidebar_position: 20
sidebar_custom_props:
  icon: 'link'
---

# Application Registration

The Spring Boot Admin Client handles the registration of your application with the Admin Server through the
`ApplicationRegistrator` and `ApplicationFactory` interfaces.

## ApplicationRegistrator

The `ApplicationRegistrator` is responsible for managing the registration lifecycle:

```java
public interface ApplicationRegistrator {

    /**
     * Registers the client application at spring-boot-admin-server.
     * @return true if successful registration on at least one admin server
     */
    boolean register();

    /**
     * Tries to deregister currently registered application
     */
    void deregister();

    /**
     * @return the id of this client as given by the admin server.
     * Returns null if not registered yet.
     */
    String getRegisteredId();
}
```

### Default Implementation

The `DefaultApplicationRegistrator` automatically handles:

- Initial registration on application startup
- Periodic re-registration (heartbeat)
- Automatic deregistration on shutdown (only if enabled, see below)
- Retry logic for failed registrations

### Configuration

```yaml title="application.yml"
spring:
  boot:
    admin:
      client:
        url: http://localhost:8080  # Admin Server URL
        period: 10000  # Registration interval in milliseconds
        auto-registration: true  # Enable auto-registration
        auto-deregistration: true  # Deregister on shutdown; default: only enabled on a detected cloud platform
```

### Registration Process

1. **Application Startup**: The `RegistrationApplicationListener` triggers registration when `ApplicationReadyEvent`
   is fired
2. **Create Application**: `ApplicationFactory` creates the registration payload
3. **HTTP POST**: Client sends POST request to `/instances` endpoint
4. **Receive ID**: Server responds with an instance ID
5. **Periodic Heartbeat**: Client re-registers at configured intervals
6. **Shutdown Hook**: If `auto-deregistration` is enabled, the application deregisters on `ContextClosedEvent`.
   It defaults to `true` only when a cloud platform is detected and to `false` otherwise

## ApplicationFactory

The `ApplicationFactory` is responsible for creating the `Application` object that contains all registration
information.

```java
public interface ApplicationFactory {
    Application createApplication();
}
```

### Default Implementation: DefaultApplicationFactory

The default factory gathers information from:

- `InstanceProperties` - Client configuration
- `ServerProperties` - Web server configuration
- `ManagementServerProperties` - Actuator configuration
- `PathMappedEndpoints` - Actuator endpoint mappings
- `MetadataContributor` - Custom metadata

```java
@Override
public Application createApplication() {
    return Application.create(getName())
        .healthUrl(getHealthUrl())
        .managementUrl(getManagementUrl())
        .serviceUrl(getServiceUrl())
        .metadata(getMetadata())
        .build();
}
```

### Application Properties

#### Name

```yaml
spring:
  boot:
    admin:
      client:
        instance:
          name: ${spring.application.name}  # Application name
```

#### Service URL

The URL where your application can be accessed:

```yaml
spring:
  boot:
    admin:
      client:
        instance:
          service-url: https://my-app.example.com
          # or let it auto-detect:
          service-base-url: https://my-app.example.com
          service-path: /
```

Auto-detection uses:

1. Configured `service-url` (highest priority)
2. `service-base-url` + `service-path`
3. Auto-detected from server properties

#### Management URL

URL for actuator endpoints:

```yaml
spring:
  boot:
    admin:
      client:
        instance:
          management-url: https://my-app.example.com/actuator
          # or
          management-base-url: https://my-app.example.com
management:
  endpoints:
    web:
      base-path: /actuator
```

#### Health URL

Specific health endpoint URL:

```yaml
spring:
  boot:
    admin:
      client:
        instance:
          health-url: https://my-app.example.com/actuator/health
```

### Host Type

Control how the service host is determined:

```yaml
spring:
  boot:
    admin:
      client:
        instance:
          service-host-type: IP  # or HOST_NAME, CANONICAL_HOST_NAME (default)
```

- **`IP`**: Use the IP address
- **`HOST_NAME`**: Use the host name
- **`CANONICAL_HOST_NAME`** (default): Use the canonical (fully qualified) host name

### Spring Cloud InetUtils

When Spring can select a single Spring Cloud `InetUtils` candidate, such as the only bean or a primary bean, the client uses it to select the local address for registration.
The servlet and reactive factories retain their usual context paths and management URL handling.

For example, prefer a network and ignore interfaces through Spring Cloud configuration:

```yaml
spring:
  cloud:
    inetutils:
      preferred-networks:
        - '192.168.'
      ignored-interfaces:
        - 'docker.*'
  boot:
    admin:
      client:
        instance:
          service-host-type: IP
```

Explicit registration URLs, `server.address`, and `management.server.address` retain their usual precedence.
If `InetUtils` returns no address, the client falls back to `InetAddress.getLocalHost()`.
Applications without an eligible `InetUtils` candidate and applications deployed to external servlet containers without Spring Boot’s embedded web-server support continue to use the default factories.
Custom `ApplicationFactory` beans and the Cloud Foundry factory take precedence over the InetUtils factories.

### Custom ApplicationFactory

Create a custom factory for specialized registration logic:

```java
@Component
public class CustomApplicationFactory implements ApplicationFactory {

    private final InstanceProperties instance;
    private final Environment environment;

    public CustomApplicationFactory(InstanceProperties instance,
                                   Environment environment) {
        this.instance = instance;
        this.environment = environment;
    }

    @Override
    public Application createApplication() {
        Map<String, String> metadata = new HashMap<>();
        metadata.put("environment", environment.getProperty("app.environment"));
        metadata.put("version", environment.getProperty("app.version"));
        metadata.put("region", environment.getProperty("cloud.region"));

        return Application.create(instance.getName())
            .healthUrl(buildHealthUrl())
            .managementUrl(buildManagementUrl())
            .serviceUrl(buildServiceUrl())
            .metadata(metadata)
            .build();
    }

    private String buildHealthUrl() {
        // Custom logic to build health URL
        return "https://my-app.com/health";
    }

    private String buildManagementUrl() {
        // Custom logic to build management URL
        return "https://my-app.com/management";
    }

    private String buildServiceUrl() {
        // Custom logic to build service URL
        return "https://my-app.com";
    }
}
```

To reuse the standard URL and metadata logic, extend `AbstractApplicationFactory` instead and implement only
`getServiceBaseUrl()` and `getManagementBaseUrl()`.

## Specialized ApplicationFactories

### Servlet ApplicationFactory

For servlet-based applications:

```java
public class ServletApplicationFactory extends DefaultApplicationFactory {
    // Detects servlet port and context path automatically
}
```

### Reactive ApplicationFactory

For WebFlux applications:

```java
public class ReactiveApplicationFactory extends DefaultApplicationFactory {
    // Detects Netty port and context automatically
}
```

### Servlet Container ApplicationFactory

For WAR deployments to an external servlet container (e.g. Tomcat) where Spring Boot's embedded web server
infrastructure (`spring-boot-web-server`) is not on the classpath:

```java
public class ServletContainerApplicationFactory extends AbstractApplicationFactory {
    // Uses servlet context path and dispatcher servlet path,
    // but cannot detect host and port
}
```

Automatically activated when `spring-boot-web-server` is missing, which is the default when the embedded container
is declared as `provided` (Maven) or `providedRuntime` (Gradle).

The application cannot determine the container's host and port, so `service-base-url` (or `service-url`) is required:

```yaml title="application.yml"
spring:
  boot:
    admin:
      client:
        instance:
          service-base-url: http://my-tomcat:8080
```

With a WAR deployed as `demo.war`, the client registers:

- service URL: `http://my-tomcat:8080/demo`
- management URL: `http://my-tomcat:8080/demo/actuator`
- health URL: `http://my-tomcat:8080/demo/actuator/health`

A separate management port (`management.server.port`) is not supported in this mode; use `management-base-url` if
actuator endpoints are reachable under a different URL.

### Cloud Foundry ApplicationFactory

For Cloud Foundry deployments:

`CloudFoundryApplicationFactory` extends `DefaultApplicationFactory` and only overrides the service base URL:

- `spring.boot.admin.client.instance.service-base-url`, if set
- otherwise the first entry of `vcap.application.uris`, prefixed with `http://`
- otherwise the default behavior

The `vcap.application.application_id` and `vcap.application.instance_index` values are not used for URLs. If both are
present, they are added to the registration metadata as `applicationId` and `instanceId` by the
`CloudFoundryMetadataContributor`.

Automatically activated when Cloud Foundry is detected.

## Application Class

The `Application` class represents the registration payload:

```java
public class Application {
    private final String name;
    private final String managementUrl;
    private final String healthUrl;
    private final String serviceUrl;
    private final Map<String, String> metadata;

    // Builder pattern
    public static Builder create(String name) {
        return new Builder(name);
    }
}
```

### Building an Application

```java
Application app = Application.create("my-application")
    .healthUrl("http://localhost:8080/actuator/health")
    .managementUrl("http://localhost:8080/actuator")
    .serviceUrl("http://localhost:8080")
    .metadata("version", "1.0.0")
    .metadata("environment", "production")
    .build();
```

## Registration Lifecycle

The Spring Boot Admin Client does not publish its own registration events. The `RegistrationApplicationListener`
registers the application on `ApplicationReadyEvent` and deregisters it on `ContextClosedEvent`.

On the Admin Server, registrations are published as `InstanceEvent`s (e.g. `InstanceRegisteredEvent`,
`InstanceDeregisteredEvent`). These are not Spring `ApplicationEvent`s, so `@EventListener` does not receive them.
This is a **server-side** feature: subscribe to the `InstanceEventStore` in the Admin Server application (or implement
a notifier based on `AbstractEventNotifier#doNotify`). See [Event Types](../10-reference/10-event-types.md) for details.

```java
@Component
public class InstanceEventListener {

    private static final Logger log = LoggerFactory.getLogger(InstanceEventListener.class);

    public InstanceEventListener(InstanceEventStore eventStore) {
        Flux.from(eventStore).subscribe(this::onEvent);
    }

    private void onEvent(InstanceEvent event) {
        if (event instanceof InstanceRegisteredEvent) {
            log.info("Registered instance: {}", event.getInstance());
        }
        else if (event instanceof InstanceDeregisteredEvent) {
            log.info("Deregistered instance: {}", event.getInstance());
        }
    }
}
```

## Custom Registrator

Implement custom registration logic:

```java
@Component
public class CustomApplicationRegistrator implements ApplicationRegistrator {

    private static final Logger log = LoggerFactory.getLogger(CustomApplicationRegistrator.class);

    private final ApplicationFactory applicationFactory;
    private final RegistrationClient registrationClient;
    private final String adminUrl;
    private volatile String registeredId;

    public CustomApplicationRegistrator(ApplicationFactory applicationFactory,
            RegistrationClient registrationClient,
            ClientProperties client) {
        this.applicationFactory = applicationFactory;
        this.registrationClient = registrationClient;
        this.adminUrl = client.getAdminUrl()[0];
    }

    @Override
    public boolean register() {
        Application application = applicationFactory.createApplication();

        try {
            this.registeredId = registrationClient.register(adminUrl, application);
            log.info("Registered as: {}", registeredId);
            return true;
        } catch (Exception e) {
            log.error("Registration failed", e);
            return false;
        }
    }

    @Override
    public void deregister() {
        if (registeredId != null) {
            try {
                registrationClient.deregister(adminUrl, registeredId);
                log.info("Deregistered successfully");
            } catch (Exception e) {
                log.error("Deregistration failed", e);
            }
        }
    }

    @Override
    public String getRegisteredId() {
        return registeredId;
    }
}
```

## Troubleshooting

### Registration Fails

Check:

- Admin Server URL is correct and accessible
- Network connectivity between client and server
- Firewall rules allow outbound connections
- Admin Server is running and healthy
- Credentials are correct if security is enabled

### Instance Not Appearing

Verify:

- Registration returned successfully (check logs)
- Application name is configured
- Health endpoint is accessible from Admin Server
- Actuator endpoints are exposed

### Repeated Re-registrations

This is normal behavior - the client re-registers periodically as a heartbeat. Adjust the period if needed:

```yaml
spring:
  boot:
    admin:
      client:
        period: 30000  # 30 seconds instead of default 10
```

## Best Practices

1. **Use environment-specific URLs** for service URL in different environments
2. **Configure appropriate metadata** to help identify instances
3. **Set reasonable registration periods** - too frequent causes unnecessary load
4. **Enable auto-deregistration** (`spring.boot.admin.client.auto-deregistration=true`) for clean shutdown; it is not
   enabled by default outside cloud platforms
5. **Use service discovery** for dynamic environments instead of direct client registration
6. **Monitor registration logs** to ensure successful registration
7. **Configure health check paths** correctly for proper monitoring

## See Also

- [Metadata](./30-metadata.md) - Learn about custom metadata
- [Service Discovery](./40-service-discovery.md) - Alternative registration using Spring Cloud Discovery
- [Client Configuration](./80-configuration.md) - Complete configuration reference
- [Client Features](./10-client-features.md) - Additional client capabilities
