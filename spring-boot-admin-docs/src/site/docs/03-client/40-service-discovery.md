---
sidebar_position: 40
sidebar_custom_props:
  icon: 'cloud'
---

# Service Discovery Integration

Spring Boot Admin integrates seamlessly with Spring Cloud Discovery services, allowing automatic registration without
the Spring Boot Admin Client library.

## Overview

When using service discovery, the Admin Server discovers applications automatically through the discovery client. This
eliminates the need for:

- Spring Boot Admin Client dependency
- Explicit Admin Server URL configuration
- Manual registration code

## Supported Discovery Services

- **Eureka** (Netflix)
- **Consul** (HashiCorp)
- **Zookeeper** (Apache)
- **Kubernetes** (via Spring Cloud Kubernetes)

## Eureka Integration

### Server Setup

Add Eureka Client to your Admin Server (versions are managed by the BOMs described in
[Integration](../04-integration/index.md#dependency-versions)):

```xml title="pom.xml"
<dependency>
    <groupId>org.springframework.cloud</groupId>
    <artifactId>spring-cloud-starter-netflix-eureka-client</artifactId>
</dependency>
```

Enable discovery in your Admin Server:

```java title="SpringBootAdminApplication.java"
import org.springframework.cloud.client.discovery.EnableDiscoveryClient;
import de.codecentric.boot.admin.server.config.EnableAdminServer;

@EnableDiscoveryClient
@EnableAdminServer
@SpringBootApplication
public class SpringBootAdminApplication {
    public static void main(String[] args) {
        SpringApplication.run(SpringBootAdminApplication.class, args);
    }
}
```

Configure Eureka connection:

```yaml title="application.yml"
spring:
  application:
    name: spring-boot-admin-server

eureka:
  client:
    serviceUrl:
      defaultZone: http://localhost:8761/eureka/
    registryFetchIntervalSeconds: 5
  instance:
    leaseRenewalIntervalInSeconds: 10
    health-check-url-path: /actuator/health

management:
  endpoints:
    web:
      exposure:
        include: "*"
  endpoint:
    health:
      show-details: ALWAYS
```

### Client Setup

Add Eureka Client to your application (no Admin Client needed):

```xml title="pom.xml"
<dependency>
    <groupId>org.springframework.cloud</groupId>
    <artifactId>spring-cloud-starter-netflix-eureka-client</artifactId>
</dependency>
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-actuator</artifactId>
</dependency>
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-webmvc</artifactId>
</dependency>
```

Enable discovery:

```java
@EnableDiscoveryClient
@SpringBootApplication
public class MyApplication {
    public static void main(String[] args) {
        SpringApplication.run(MyApplication.class, args);
    }
}
```

Configure Eureka and expose endpoints:

```yaml title="application.yml"
spring:
  application:
    name: my-application

eureka:
  client:
    serviceUrl:
      defaultZone: http://localhost:8761/eureka/
  instance:
    leaseRenewalIntervalInSeconds: 10
    health-check-url-path: /actuator/health
    metadata-map:
      startup: ${random.int}  # Triggers info update on restart
      user.name: ${spring.security.user.name}  # For secured actuators
      user.password: ${spring.security.user.password}

management:
  endpoints:
    web:
      exposure:
        include: "*"
  endpoint:
    health:
      show-details: ALWAYS
```

:::note
`user-name`/`user-password` and `username`/`userpassword` are equivalent to `user.name`/`user.password`. The credentials
are sent to the server as metadata and are visible to anyone who can read the registry or the metadata. The server only
masks values of keys matching its sanitize patterns in its API output.
:::

### Eureka Metadata

Add custom metadata through Eureka:

```yaml title="application.yml"
eureka:
  instance:
    metadata-map:
      startup: ${random.int}
      tags.environment: production
      tags.region: us-east-1
      team: platform
      version: ${spring.application.version}
```

## Consul Integration

### Server Setup

```xml title="pom.xml"
<dependency>
    <groupId>org.springframework.cloud</groupId>
    <artifactId>spring-cloud-starter-consul-discovery</artifactId>
</dependency>
```

```java
@EnableDiscoveryClient
@EnableAdminServer
@SpringBootApplication
public class SpringBootAdminApplication {
    public static void main(String[] args) {
        SpringApplication.run(SpringBootAdminApplication.class, args);
    }
}
```

```yaml title="application.yml"
spring:
  application:
    name: spring-boot-admin-server
  cloud:
    consul:
      host: localhost
      port: 8500
      discovery:
        prefer-ip-address: true
        health-check-interval: 10s
```

### Client Setup

```xml title="pom.xml"
<dependency>
    <groupId>org.springframework.cloud</groupId>
    <artifactId>spring-cloud-starter-consul-discovery</artifactId>
</dependency>
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-actuator</artifactId>
</dependency>
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-webmvc</artifactId>
</dependency>
```

```yaml title="application.yml"
spring:
  application:
    name: my-application
  cloud:
    consul:
      host: localhost
      port: 8500
      discovery:
        metadata:
          user-name: ${spring.security.user.name}  # Note: dashes not dots!
          user-password: ${spring.security.user.password}
          environment: production
          management-context-path: ${management.endpoints.web.base-path:/actuator}

management:
  endpoints:
    web:
      exposure:
        include: "*"
```

:::warning
Consul does not allow dots (`.`) in metadata keys. Use dashes (`-`) instead:

- ✅ `user-name` or `username`
- ❌ `user.name`
- ❌ `user_name` (not recognised)
  :::

## Zookeeper Integration

### Server Setup

```xml title="pom.xml"
<dependency>
    <groupId>org.springframework.cloud</groupId>
    <artifactId>spring-cloud-starter-zookeeper-discovery</artifactId>
</dependency>
```

```yaml title="application.yml"
spring:
  application:
    name: spring-boot-admin-server
  cloud:
    zookeeper:
      connect-string: localhost:2181
      discovery:
        enabled: true
```

### Client Setup

```xml title="pom.xml"
<dependency>
    <groupId>org.springframework.cloud</groupId>
    <artifactId>spring-cloud-starter-zookeeper-discovery</artifactId>
</dependency>
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-actuator</artifactId>
</dependency>
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-webmvc</artifactId>
</dependency>
```

```yaml title="application.yml"
spring:
  application:
    name: my-application
  cloud:
    zookeeper:
      connect-string: localhost:2181
      discovery:
        metadata:
          user.name: ${spring.security.user.name}
          user.password: ${spring.security.user.password}
          management.context-path: /actuator
```

:::note
The dash forms (`user-name`/`user-password`, `username`/`userpassword`) are equivalent to the dotted keys. The
credentials are sent to the server as metadata and are visible to anyone who can read the registry or the metadata. The
server only masks values of keys matching its sanitize patterns in its API output.
:::

## Filtering Discovered Services

By default, the Admin Server registers all discovered services. Discovery can be restricted with the properties below.
Independently of that, an `InstanceFilter` can hide instances from the results.

### Discovery Filtering

```yaml title="application.yml"
spring:
  boot:
    admin:
      discovery:
        ignored-services: consul,eureka,zookeeper  # Don't register these discovered services
```

Instances can also be filtered by metadata:

```yaml title="application.yml"
spring:
  boot:
    admin:
      discovery:
        services: "*"  # Only register matching service IDs (default: *)
        ignored-services: consul,eureka,zookeeper
        instances-metadata:
          monitorable: "true"  # Only register instances with this metadata
        ignored-instances-metadata:
          internal: "true"  # Don't register instances with this metadata
```

### Custom InstanceFilter

An `InstanceFilter` is applied by the `InstanceRegistry` to all instances, whether they were registered by a client or
discovered. It only filters the read results (`getInstances()` and `getInstance(id)`): matching instances are hidden
from the API and UI, but they are still registered and their status is still polled. Return `true` to keep an
instance, `false` to hide it.

```java
import de.codecentric.boot.admin.server.domain.entities.Instance;
import de.codecentric.boot.admin.server.services.InstanceFilter;
import org.springframework.stereotype.Component;

import java.util.Locale;

@Component
public class CustomInstanceFilter implements InstanceFilter {

    @Override
    public boolean filter(Instance instance) {
        String name = instance.getRegistration().getName().toLowerCase(Locale.ROOT);

        if (name.startsWith("internal-")) {
            return false;
        }

        String monitorable = instance.getRegistration().getMetadata().get("monitorable");
        return "true".equals(monitorable);
    }
}
```

Eureka registers application names in upper case, so the example lower-cases the name before comparing.

## Management Context Path

If your management endpoints are on a different port or path:

```yaml title="application.yml (Client)"
management:
  server:
    port: 9090  # Management on different port
    base-path: /management

eureka:
  instance:
    metadata-map:
      management.port: 9090
      management.context-path: /management/actuator
```

The `management.context-path` metadata value is used verbatim, so it must be the full path
to the actuator root (here `management.server.base-path` + `/actuator`).

## Health Check Configuration

Configure health check paths for discovery:

```yaml title="application.yml"
eureka:
  instance:
    health-check-url-path: /actuator/health
    health-check-url: http://my-app.example.com/actuator/health
    status-page-url-path: /actuator/info
    home-page-url: /
```

## Service URL vs Management URL

Discovery services may return different URLs for the service and management endpoints:

```yaml title="application.yml"
eureka:
  instance:
    metadata-map:
      management.context-path: /actuator  # Management endpoint path
      service-url: https://my-app.example.com  # Public service URL
      management.port: 8081  # Internal management port
      management.address: internal-app  # Internal management host
```

## Securing Discovered Services

Pass credentials through metadata:

```yaml title="application.yml"
eureka:
  instance:
    metadata-map:
      user.name: admin
      user.password: ${ACTUATOR_PASSWORD}
```

Or configure on the Admin Server:

```yaml title="application.yml (Admin Server)"
spring:
  boot:
    admin:
      instance-auth:
        enabled: true
        default-user-name: admin
        default-password: ${DEFAULT_PASSWORD}
        service-map:
          MY-APPLICATION:
            user-name: app-admin
            user-password: ${APP_PASSWORD}
```

The `service-map` key is matched exactly (case-sensitive) against the registered service name. Eureka registers
application names in upper case (`MY-APPLICATION`), so use the upper-case name there. For Consul and Zookeeper, use the
service name as registered.

## Advantages of Service Discovery

1. **No Client Library Required**: Applications don't need Spring Boot Admin Client
2. **Automatic Discovery**: New instances automatically appear
3. **Centralized Configuration**: Manage discovery in one place
4. **Load Balancing**: Discovery services handle load balancing
5. **Health Checks**: Built-in health check integration
6. **Service Metadata**: Rich metadata support

## Disadvantages

1. **Additional Infrastructure**: Requires running discovery service
2. **Network Complexity**: Additional network hop
3. **Discovery Lag**: Slight delay in detecting new instances
4. **Metadata Limitations**: Some discovery services have metadata restrictions

## Mixed Mode

You can use both service discovery and direct client registration simultaneously:

```yaml title="application.yml"
spring:
  boot:
    admin:
      client:
        url: http://localhost:8080  # Direct registration
        auto-registration: true

eureka:
  client:
    enabled: true  # Also register with Eureka
```

This provides redundancy if one registration method fails.

## Troubleshooting

### Application Not Discovered

1. **Check Discovery Registration**:
   ```bash
   # For Eureka
   curl http://localhost:8761/eureka/apps
   ```

2. **Verify Admin Server Discovery Client**: Ensure `@EnableDiscoveryClient` is present

3. **Check Network Connectivity**: Admin Server must reach discovery service

4. **Review Metadata**: Ensure management URLs are correct

### Incorrect Management URL

Set explicit management metadata:

```yaml
eureka:
  instance:
    metadata-map:
      management.port: ${management.server.port:${server.port:8080}}
      management.context-path: ${management.endpoints.web.base-path:/actuator}
```

### Health Check Failures

Ensure health endpoint is accessible:

```yaml
management:
  endpoint:
    health:
      show-details: ALWAYS
  endpoints:
    web:
      exposure:
        include: health,info
```

## Best Practices

1. **Use Metadata for Configuration**: Leverage metadata for flexible configuration
2. **Set Appropriate Intervals**: Balance between freshness and load
3. **Implement Filters**: Don't monitor unnecessary services
4. **Secure Metadata Transmission**: Use secure discovery service connections
5. **Monitor Discovery Health**: Ensure discovery service is healthy
6. **Document Metadata Schema**: Maintain clear metadata conventions
7. **Test Failover**: Verify behavior when discovery service is down

## See Also

- [Registration](./20-registration.md) - Direct client registration
- [Metadata](./30-metadata.md) - Working with metadata
- [Eureka Sample](../09-samples/30-sample-eureka.md) - Complete Eureka example
- [Consul Sample](../09-samples/40-sample-consul.md) - Complete Consul example
- [Security](../02-server/02-security.md) - Securing discovered services
