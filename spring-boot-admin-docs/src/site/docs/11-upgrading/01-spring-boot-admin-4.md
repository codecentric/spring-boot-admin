---
sidebar_custom_props:
  icon: 'arrow-up'
---

# To Spring Boot Admin 4

This guide covers the breaking changes, deprecated features, and migration steps required to upgrade from Spring Boot
Admin 3.x to 4.x.

## Prerequisites

Before upgrading to Spring Boot Admin 4, ensure your application meets these requirements:

- **Spring Boot 4.x** - Spring Boot Admin 4.x.y requires Spring Boot 4.x with the same minor version (for example, Spring Boot Admin 4.1.x requires Spring Boot 4.1.x)
- **Java 17+** - Minimum Java version is 17
- **Review dependencies** - Check that all third-party dependencies are compatible with Spring Boot 4

:::tip Java Version Compatibility
Spring Boot Admin strives to support the same Java baseline version as the corresponding Spring Boot version. This
means:

- Spring Boot Admin 4.x supports the same minimum Java version as Spring Boot 4.x (Java 17+)
- Future Spring Boot Admin releases will align with Spring Boot's Java requirements

Always check the [Spring Boot documentation](https://docs.spring.io/spring-boot/system-requirements.html) for the
supported Java versions of your Spring Boot version.
:::

---

## Breaking Changes

### 1. Nullable Annotations Change

**What Changed:**

Spring Boot Admin 4 replaces Spring's nullable annotations with JSpecify annotations for better null-safety across the
Java ecosystem.

**Migration:**

```java
// Before (Spring Boot Admin 3.x)
import org.springframework.lang.Nullable;

public class MyService {
    public void process(@Nullable String value) {
        // ...
    }
}
```

```java
// After (Spring Boot Admin 4.x)
import org.jspecify.annotations.Nullable;

public class MyService {
    public void process(@Nullable String value) {
        // ...
    }
}
```

**Action Required:**

If you extend Spring Boot Admin classes or implement interfaces using `@Nullable` annotations:

1. Add JSpecify dependency to your `pom.xml`:

```xml
<dependency>
    <groupId>org.jspecify</groupId>
    <artifactId>jspecify</artifactId>
    <version>1.0.0</version>
</dependency>
```

2. Update your imports from `org.springframework.lang.Nullable` to `org.jspecify.annotations.Nullable`

---

### 2. HTTP Client Configuration Changes

**What Changed:**

Spring Boot Admin 4 modernizes HTTP client usage:

- **Client**: Now uses `RestClient` exclusively (replaces `WebClient` autoconfiguration)
- **Server**: Uses `WebClient` for instance communication and `RestTemplate` for notifiers

**Migration:**

#### For Admin Client

The client autoconfiguration now provides `RestClient` instead of `WebClient`:

```java
// Before (Spring Boot Admin 3.x)
@Bean
public WebClient.Builder webClientBuilder() {
    return WebClient.builder()
        .defaultHeader("X-Custom-Header", "value");
}
```

```java
// After (Spring Boot Admin 4.x)
@Bean
public RestClient.Builder restClientBuilder() {
    return RestClient.builder()
        .defaultHeader("X-Custom-Header", "value");
}
```

#### For Admin Server

No changes required - the server continues using `WebClient` for instance communication:

```java
// Server-side customization (unchanged)
@Bean
public InstanceWebClientCustomizer instanceWebClientCustomizer() {
    return (builder) -> builder.webClient(WebClient.builder()
        .clientConnector(new ReactorClientHttpConnector(HttpClient.create()
            .option(ChannelOption.CONNECT_TIMEOUT_MILLIS, 5000))));
}
```

**Action Required:**

- If you customize the client's HTTP configuration, migrate from `WebClient.Builder` to `RestClient.Builder`
- Update any custom beans that depend on `WebClient` in client applications

---

### 3. Property Rename: `prefer-ip` Deprecated

**What Changed:**

The property `spring.boot.admin.client.instance.prefer-ip` is deprecated in favor of the more flexible
`spring.boot.admin.client.instance.service-host-type`. It is still read, but will be removed in a future release.

**Migration:**

```yaml
# Before (Spring Boot Admin 3.x)
spring:
  boot:
    admin:
      client:
        instance:
          prefer-ip: true
```

```yaml
# After (Spring Boot Admin 4.x)
spring:
  boot:
    admin:
      client:
        instance:
          service-host-type: IP  # Options: IP, HOST_NAME, CANONICAL_HOST_NAME
```

**Available Options:**

| Value                 | Description                                                    |
|-----------------------|----------------------------------------------------------------|
| `IP`                  | Use IP address (equivalent to old `prefer-ip: true`)           |
| `HOST_NAME`           | Use hostname                                                   |
| `CANONICAL_HOST_NAME` | Use canonical hostname (equivalent to old `prefer-ip: false`)  |

**Action Required:**

- Search your configuration files for `prefer-ip`
- Replace (the deprecated property still works) with `service-host-type: IP` (if `prefer-ip: true`) or `service-host-type: CANONICAL_HOST_NAME` (if `prefer-ip: false`)

### 4. Jolokia Compatibility

**What Changed:**

Spring Boot Admin 4 manages the Jolokia Spring Boot integration **`org.jolokia:jolokia-support-springboot` 2.6.x**, which supports Spring Boot 4.

**Action Required:**

- Jolokia 2.6.x is compatible with Spring Boot 4 and Spring Boot Admin 4.
- If you use **JMX-Bean Management**, you must add the appropriate Jolokia Spring Boot support dependency to each
  client application, matching the client's Spring Boot major version (for example, `jolokia-support-springboot`
  for Spring Boot 4+ clients and `jolokia-support-springboot3` for Spring Boot 3.x clients). For Spring Boot 2.x
  applications managed by Spring Boot Admin 2 or 3, use `jolokia-core` as described in the corresponding SBA
  version documentation. See the [JMX-Bean Management](../03-client/10-client-features.md#jmx-bean-management)
  section for the exact dependency coordinates per Spring Boot version.

### 5. Jackson 3

**What Changed:**

Spring Boot 4 uses Jackson 3 (`tools.jackson`) by default, and the Spring Boot Admin Server builds on it. The
server's Jackson module (`AdminServerModule`) is a `tools.jackson.databind.module.SimpleModule` and is registered as a
bean in the server's web configuration. Its custom serializers, deserializers and mixins are written against
`tools.jackson.databind`. Note that the Jackson annotations (`com.fasterxml.jackson.annotation`) keep their package.

**Action Required:**

If you use a custom Jackson 2 `ObjectMapper` or Jackson 2 modules together with Spring Boot Admin types, migrate them
to Jackson 3 (`tools.jackson`). To use the Admin Server module with your own mapper, add it to a `JsonMapper` builder:

```java
JsonMapper.Builder builder = JsonMapper.builder();
builder.addModule(new AdminServerModule(metadataKeysToSanitize));
JsonMapper mapper = builder.build();
```

---

## Migration Checklist

Follow these steps to ensure a smooth upgrade:

### Step 1: Update Dependencies

Update your `pom.xml`:

```xml
<properties>
    <spring-boot.version>4.1.2</spring-boot.version>
    <spring-boot-admin.version>4.1.4</spring-boot-admin.version>
</properties>

<dependencies>
    <!-- Admin Server -->
    <dependency>
        <groupId>de.codecentric</groupId>
        <artifactId>spring-boot-admin-starter-server</artifactId>
        <version>${spring-boot-admin.version}</version>
    </dependency>

    <!-- Admin Client -->
    <dependency>
        <groupId>de.codecentric</groupId>
        <artifactId>spring-boot-admin-starter-client</artifactId>
        <version>${spring-boot-admin.version}</version>
    </dependency>
</dependencies>
```

### Step 2: Update Configuration

1. **Replace deprecated `prefer-ip` property:**

```bash
# Find and replace in all configuration files
grep -r "prefer-ip" src/main/resources/
# Replace with service-host-type
```

2. **Review HTTP client customizations:**

```bash
# Check for WebClient customizations in client apps
grep -r "WebClient.Builder" src/main/java/
```

### Step 3: Update Code

1. **Update nullable annotations:**

```bash
# Find all Spring nullable imports
find src -name "*.java" -exec grep -l "org.springframework.lang.Nullable" {} \;

# Replace with JSpecify
sed -i 's/org.springframework.lang.Nullable/org.jspecify.annotations.Nullable/g' <files>
```

2. **Migrate client HTTP configuration:**

Review and update any beans creating `WebClient.Builder` for the Admin Client.

### Step 4: Test

1. **Start the Admin Server:**

```bash
mvn spring-boot:run
```

2. **Register a client application**
3. **Verify functionality:**
    - Instance registration works
    - Health checks update correctly
    - Actuator endpoints are accessible
    - Notifications fire properly
    - JMX operations work via Jolokia

### Step 5: Monitor Logs

Watch for deprecation warnings or errors:

```bash
tail -f logs/spring-boot-admin.log | grep -i "deprecat\|error\|warn"
```

---

## Getting Help

If you encounter issues during the upgrade:

1. **Check the changelog**: Review detailed changes in
   the [release notes](https://github.com/codecentric/spring-boot-admin/releases)
2. **Search existing issues**: [GitHub Issues](https://github.com/codecentric/spring-boot-admin/issues)
3. **Ask the community**: [Stack Overflow](https://stackoverflow.com/questions/tagged/spring-boot-admin) with tag
   `spring-boot-admin`
4. **Report bugs**: Create an issue on [GitHub](https://github.com/codecentric/spring-boot-admin/issues/new)

---

## Summary

**Key Changes:**

- ✅ Update to Spring Boot 4.x (same minor as Spring Boot Admin)
- ✅ Replace `org.springframework.lang.Nullable` with `org.jspecify.annotations.Nullable`
- ✅ Migrate client from `WebClient` to `RestClient`
- ✅ Replace deprecated `prefer-ip` with `service-host-type`

Most applications can upgrade with minimal code changes, primarily focused on configuration updates and dependency
management.
