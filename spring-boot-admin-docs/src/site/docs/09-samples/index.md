---

sidebar_position: 70
sidebar_custom_props:
  icon: 'file-code'
---

# Sample Projects

Spring Boot Admin includes several sample projects demonstrating different deployment scenarios and integration
patterns. These samples provide working examples you can use as starting points for your own implementations.

## Available Samples

### Basic Deployments

- **[Servlet Sample](./10-sample-servlet.md)** - Traditional servlet-based deployment with security
- **[Reactive Sample](./20-sample-reactive.md)** - WebFlux reactive deployment

### Service Discovery

- **[Eureka Sample](./30-sample-eureka.md)** - Netflix Eureka integration
- **[Consul Sample](./40-sample-consul.md)** - HashiCorp Consul integration
- **[Zookeeper Sample](./50-sample-zookeeper.md)** - Apache Zookeeper integration

### Advanced

- **[Hazelcast Sample](./60-sample-hazelcast.md)** - Clustered deployment with Hazelcast
- **[Custom UI Sample](./70-sample-custom-ui.md)** - Custom UI extensions and branding
- **[MCP Sample](../07-mcp/)** - AI assistant integration via Model Context Protocol

## Repository Location

The samples listed above live in
the [Spring Boot Admin GitHub repository](https://github.com/codecentric/spring-boot-admin/tree/master/spring-boot-admin-samples):

```
spring-boot-admin-samples/
├── spring-boot-admin-sample-servlet/
├── spring-boot-admin-sample-reactive/
├── spring-boot-admin-sample-war/
├── spring-boot-admin-sample-eureka/
├── spring-boot-admin-sample-consul/
├── spring-boot-admin-sample-zookeeper/
├── spring-boot-admin-sample-hazelcast/
├── spring-boot-admin-sample-custom-ui/
└── spring-boot-admin-sample-mcp/
```

Additional example projects covering specific use cases and infrastructure (discovery setups, proxies and similar) live
in the separate
[spring-boot-admin-runtime-playground](https://github.com/codecentric/spring-boot-admin-runtime-playground)
repository.

## Running the Samples

### Prerequisites

- Java 17 or higher
- Maven 3.9 or higher
- Docker (optional, for some samples)

### Build All Samples

```bash
git clone https://github.com/codecentric/spring-boot-admin.git
cd spring-boot-admin
mvn clean install -DskipTests
```

### Run Individual Sample

```bash
cd spring-boot-admin-samples/spring-boot-admin-sample-servlet
mvn spring-boot:run -Dspring-boot.run.profiles=insecure
```

Access the Admin UI at: `http://localhost:8080`

### Default Credentials

Most secured samples use:

- **Username**: `user`
- **Password**: See the sample's `application.yml` (for the servlet sample: `application-secure.yml`, `password`)

## Sample Features Comparison

| Feature           | Servlet | Reactive | Eureka  | Consul  | Zookeeper | Hazelcast | Custom UI | WAR     | MCP     |
|-------------------|---------|----------|---------|---------|-----------|-----------|-----------|---------|---------|
| Web Stack         | Servlet | WebFlux  | WebFlux | Servlet | Servlet   | Servlet   | Servlet   | Servlet | WebFlux |
| Security          | ✅       | ✅        | ✅       | ✅       | ✅         | ✅         | -         | ✅       | -       |
| Service Discovery | Static  | Static   | Eureka  | Consul  | Zookeeper | Static    | Static    | Static  | Static  |
| Clustering        | -       | -        | -       | -       | -         | ✅         | -         | -       | -       |
| Custom UI         | ✅       | -        | -       | -       | -         | -         | ✅         | -       | -       |
| JMX (Jolokia)     | ✅       | -        | -       | -       | -         | -         | -         | -       | -       |
| Notifications     | ✅       | -        | -       | -       | -         | ✅         | -         | -       | -       |
| MCP Server        | -       | -        | -       | -       | -         | -         | -         | -       | ✅       |

## Common Configuration

All samples share common patterns:

### Actuator Configuration

```yaml
management:
  endpoints:
    web:
      exposure:
        include: "*"
  endpoint:
    health:
      show-details: ALWAYS
```

### Logging Configuration

```yaml
logging:
  file:
    name: "target/boot-admin-sample.log"
  pattern:
    file: "%clr(%d{yyyy-MM-dd HH:mm:ss.SSS}){faint} %clr(%5p) %clr(${PID}){magenta} %clr(---){faint} %clr([%15.15t]){faint} %clr(%-40.40logger{39}){cyan} %clr(:){faint} %m%n%wEx"
```

### Build Info

All samples generate build information:

```xml
<plugin>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-maven-plugin</artifactId>
    <executions>
        <execution>
            <goals>
                <goal>build-info</goal>
            </goals>
        </execution>
    </executions>
</plugin>
```

## Quick Start Guide

### 1. Servlet Sample (Recommended for Beginners)

```bash
cd spring-boot-admin-samples/spring-boot-admin-sample-servlet
mvn spring-boot:run -Dspring-boot.run.profiles=insecure
```

Features:

- Security (`secure` profile) or no login (`insecure` profile)
- Self-monitoring
- Notification filtering and reminders
- Custom UI extensions

### 2. Eureka Sample (Recommended for Microservices)

```bash
# Start Eureka Server
docker run -d -p 8761:8761 springcloud/eureka

# Start Admin Server
cd spring-boot-admin-samples/spring-boot-admin-sample-eureka
mvn spring-boot:run
```

Features:

- Automatic service discovery
- Dynamic registration
- No client library needed

### 3. Hazelcast Sample (Clustering Example)

```bash
# Start multiple instances
cd spring-boot-admin-samples/spring-boot-admin-sample-hazelcast

# Terminal 1
SERVER_PORT=8080 mvn spring-boot:run

# Terminal 2
SERVER_PORT=8081 mvn spring-boot:run
```

Features:

- High availability
- Shared event store
- Load balancing ready

## Docker Support

Some samples include Docker Compose configurations:

```bash
cd spring-boot-admin-samples/spring-boot-admin-sample-eureka
mvn clean package -DskipTests
docker-compose up
```

## Customizing Samples

Use the samples as templates:

1. **Copy sample directory**:
   ```bash
   cp -r spring-boot-admin-sample-servlet my-admin-server
   ```

2. **Update `pom.xml`**:
   ```xml
   <artifactId>my-admin-server</artifactId>
   <name>My Admin Server</name>
   ```

3. **Customize configuration**:
    - Update `application.yml`
    - Add security configuration
    - Configure notifications

4. **Build and run**:
   ```bash
   mvn clean package
   java -jar target/my-admin-server.jar
   ```

## Testing Samples

Each sample includes tests:

```bash
cd spring-boot-admin-samples/spring-boot-admin-sample-servlet
mvn test
```

## Troubleshooting Samples

### Port Already in Use

Change the port (for samples that register themselves, also adjust `spring.boot.admin.client.url`, which is hard-coded
to `http://localhost:8080` in most samples; the Servlet sample additionally needs a profile such as `insecure`):

```bash
mvn spring-boot:run -Dspring-boot.run.profiles=insecure \
  -Dspring-boot.run.arguments="--server.port=9090 --spring.boot.admin.client.url=http://localhost:9090"
```

Or in `application.yml`:

```yaml
server:
  port: 9090
```

### Build Failures

Clean and rebuild:

```bash
mvn clean install -DskipTests
```

### Dependencies Issues

Update Spring Boot Admin version in parent POM and rebuild.

## Contributing

The samples in `spring-boot-admin-samples/` demonstrate core Spring Boot Admin features. New example projects for
specific use cases and infrastructure belong in
the [spring-boot-admin-runtime-playground](https://github.com/codecentric/spring-boot-admin-runtime-playground)
repository instead.

To add a new example there:

1. Create a directory for your use case, following the structure of the existing examples
2. Add a `README.md` with step-by-step instructions
3. Include a `docker-compose.yml` if the example needs infrastructure
4. Add the example to the playground's `README.md`

## See Also

- [Getting Started](../01-getting-started/) - Basic setup guide
- [Server Configuration](../02-server/01-server.mdx) - Server configuration options
- [Integration](../04-integration/) - Service discovery integration
- [Customization](../06-customization/) - UI and server customization
