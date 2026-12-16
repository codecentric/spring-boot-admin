# MCP Integration (experimental)

Spring Boot Admin can act as a **Model Context Protocol (MCP) server**, exposing your registered applications to AI assistants. This lets you monitor and manage your Spring Boot applications conversationally — without leaving your chat interface.

```
"What's the heap usage of payment-service?"

"Are there errors in the checkout-service logs?"

"Restart order-service"

"Refresh the configuration for inventory-service"
```

## How It Works[​](#how-it-works "Direct link to How It Works")

<!-- -->

Spring Boot Admin acts as a bridge: the AI assistant calls MCP tools, which Spring Boot Admin translates into actuator calls against your registered applications. Responses are formatted as plain text for natural display in the chat.

## Available Tools[​](#available-tools "Direct link to Available Tools")

info

Each tool group below corresponds to an actuator endpoint. For a tool to work, two conditions must be met:

1. **The tool must be enabled on the MCP server** — all tool groups are enabled by default and can be toggled via `spring.boot.admin.mcp.tools.<name>=false` (see [Configuration Reference](#configuration-reference)).
2. **The monitored application must expose the corresponding actuator endpoint** — see [Requirements in Monitored Applications](#requirements-in-monitored-applications) for the exact setup needed per tool.

### Registry (no actuator call)[​](#registry-no-actuator-call "Direct link to Registry (no actuator call)")

| Tool                | Description                                                                                         |
| ------------------- | --------------------------------------------------------------------------------------------------- |
| `list-applications` | Lists all registered applications with their instance ID, status, and management URL                |
| `get-status`        | Returns the cached status (UP/DOWN/UNKNOWN) for a named application without making an actuator call |

### Beans[​](#beans "Direct link to Beans")

| Tool         | Description                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------- |
| `list-beans` | Lists Spring application context beans with their type and scope; supports an optional name/type filter |

### Caches[​](#caches "Direct link to Caches")

| Tool          | Description                                |
| ------------- | ------------------------------------------ |
| `list-caches` | Lists all caches grouped by `CacheManager` |

### Env[​](#env "Direct link to Env")

| Tool       | Description                                                                                   |
| ---------- | --------------------------------------------------------------------------------------------- |
| `get-env`  | Resolves a single configuration property or environment variable                              |
| `list-env` | Lists all environment properties grouped by property source; supports an optional name filter |

### Health[​](#health "Direct link to Health")

| Tool         | Description                                                   |
| ------------ | ------------------------------------------------------------- |
| `get-health` | Fetches full health details including per-component breakdown |

### HTTP Exchanges[​](#http-exchanges "Direct link to HTTP Exchanges")

| Tool                 | Description                                                                               |
| -------------------- | ----------------------------------------------------------------------------------------- |
| `get-http-exchanges` | Returns recent HTTP exchanges (method, URI, status, duration); supports a limit parameter |

### Info[​](#info "Direct link to Info")

| Tool       | Description                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------ |
| `get-info` | Returns the application info (build, git and custom info contributors), flattened to dotted keys such as `build.version` |

### Logfile[​](#logfile "Direct link to Logfile")

| Tool       | Description                                            |
| ---------- | ------------------------------------------------------ |
| `get-logs` | Returns the last N lines from the application log file |

### Loggers[​](#loggers "Direct link to Loggers")

| Tool               | Description                                                                        |
| ------------------ | ---------------------------------------------------------------------------------- |
| `list-loggers`     | Lists all loggers and their effective log levels; supports an optional name filter |
| `get-logger`       | Returns the configured and effective log level for a single logger                 |
| `set-logger-level` | Changes a logger's level at runtime; pass `null` to reset to the inherited level   |

### Metrics[​](#metrics "Direct link to Metrics")

| Tool           | Description                                    |
| -------------- | ---------------------------------------------- |
| `list-metrics` | Lists all available metric names               |
| `get-metrics`  | Fetches the current value of a specific metric |

### Restart · Refresh[​](#restart--refresh "Direct link to Restart · Refresh")

| Tool                    | Description                                                    |
| ----------------------- | -------------------------------------------------------------- |
| `restart-application`   | Restarts an application via `/actuator/restart`                |
| `refresh-configuration` | Triggers a Spring Cloud config refresh via `/actuator/refresh` |

### Scheduled Tasks[​](#scheduled-tasks "Direct link to Scheduled Tasks")

| Tool                  | Description                                                                   |
| --------------------- | ----------------------------------------------------------------------------- |
| `get-scheduled-tasks` | Lists all `@Scheduled` tasks with their cron expressions or interval settings |

### Thread Dump[​](#thread-dump "Direct link to Thread Dump")

| Tool              | Description                                                              |
| ----------------- | ------------------------------------------------------------------------ |
| `get-thread-dump` | Captures a thread dump; useful for diagnosing deadlocks and hung threads |

## Quick Start[​](#quick-start "Direct link to Quick Start")

### 1. Add the MCP module[​](#1-add-the-mcp-module "Direct link to 1. Add the MCP module")

The `spring-boot-admin-starter-server-mcp` starter brings in the Spring Boot Admin server together with the MCP server. It works as a fully functional Spring Boot Admin server on its own — you get the registry and all MCP tools, but **without the Web UI**:

pom.xml

```


<dependency>

    <groupId>de.codecentric</groupId>

    <artifactId>spring-boot-admin-starter-server-mcp</artifactId>

</dependency>
```

Add `spring-boot-admin-starter-server` alongside the MCP starter if you also want the Web UI. Both run on the

same port, giving you the UI and the MCP server side by side.

If you already depend on `spring-boot-admin-starter-server` and only want to add MCP capabilities, you can

instead add the standalone `spring-boot-admin-server-mcp` module:

pom.xml

```


<dependency>

    <groupId>de.codecentric</groupId>

    <artifactId>spring-boot-admin-server-mcp</artifactId>

</dependency>
```

### 2. Enable the Admin Server[​](#2-enable-the-admin-server "Direct link to 2. Enable the Admin Server")

The Spring Boot Admin server auto-configuration is only active with `@EnableAdminServer`. Without it, no `InstanceRepository` bean exists and the MCP tools cannot start:

MyAdminServerApplication.java

```


@SpringBootApplication

@EnableAdminServer

public class MyAdminServerApplication {



	public static void main(String[] args) {

		SpringApplication.run(MyAdminServerApplication.class, args);

	}



}
```

### 3. Enable MCP in your configuration[​](#3-enable-mcp-in-your-configuration "Direct link to 3. Enable MCP in your configuration")

application.yml

```
spring:

  boot:

    admin:

      mcp:

        enabled: true
```

note

`spring.boot.admin.mcp.enabled` defaults to `false` and only controls the Spring Boot Admin tools (and the actuator client behind them). The MCP module depends on `spring-ai-starter-mcp-server-webflux`, and Spring AI's `spring.ai.mcp.server.enabled` defaults to `true`. Adding the module therefore exposes the `/mcp` endpoint even when `spring.boot.admin.mcp.enabled=false`, just without any tools. To switch the MCP server off completely, also set `spring.ai.mcp.server.enabled=false` or remove the dependency.

### 4. Connect your AI assistant[​](#4-connect-your-ai-assistant "Direct link to 4. Connect your AI assistant")

Once the server is running, point your AI tool at the MCP endpoint:

```
http://localhost:8080/mcp
```

See the [AI Tool Configuration](#ai-tool-configuration) section below for tool-specific instructions.

## AI Tool Configuration[​](#ai-tool-configuration "Direct link to AI Tool Configuration")

### OpenCode[​](#opencode "Direct link to OpenCode")

Add to your `opencode.json` (global at `~/.config/opencode/opencode.json` or per-project):

opencode.json

```
{

  "$schema": "https://opencode.ai/config.json",

  "mcp": {

    "spring-boot-admin": {

      "type": "remote",

      "url": "http://localhost:8080/mcp",

      "enabled": true

    }

  }

}
```

Verify the connection:

```
opencode mcp list
```

You should see `spring-boot-admin connected`. Then ask naturally in any session:

```
list all registered spring boot applications

what is the health of payment-service?

get the last 100 log lines for order-service

restart checkout-service
```

### Claude Desktop[​](#claude-desktop "Direct link to Claude Desktop")

Add to your Claude Desktop configuration file:

* **macOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`
* **Windows**: `%APPDATA%\Claude\claude_desktop_config.json`

`claude_desktop_config.json` only supports local (stdio) servers. To reach the remote `/mcp` endpoint, either add it as a custom connector in Claude Desktop (**Settings → Connectors**), or bridge it with the third-party [`mcp-remote`](https://www.npmjs.com/package/mcp-remote) package (requires Node.js):

claude\_desktop\_config.json

```
{

  "mcpServers": {

    "spring-boot-admin": {

      "command": "npx",

      "args": ["-y", "mcp-remote", "http://localhost:8080/mcp"]

    }

  }

}
```

Restart Claude Desktop after saving. The Spring Boot Admin tools will appear in the tool list.

### Claude Code (claude.ai/code)[​](#claude-code-claudeaicode "Direct link to Claude Code (claude.ai/code)")

Add to your project or global MCP configuration:

.mcp.json

```
{

  "mcpServers": {

    "spring-boot-admin": {

      "type": "http",

      "url": "http://localhost:8080/mcp"

    }

  }

}
```

### Cursor[​](#cursor "Direct link to Cursor")

Add to your Cursor MCP settings (`~/.cursor/mcp.json`):

\~/.cursor/mcp.json

```
{

  "mcpServers": {

    "spring-boot-admin": {

      "url": "http://localhost:8080/mcp"

    }

  }

}
```

### Generic MCP Client[​](#generic-mcp-client "Direct link to Generic MCP Client")

Any MCP client that supports **Streamable HTTP** transport can connect:

* **Endpoint**: `POST http://localhost:8080/mcp`
* **Transport**: Streamable HTTP (MCP spec 2025-03-26)
* **Auth**: none by default (see [Security](#security))

## Example Conversations[​](#example-conversations "Direct link to Example Conversations")

### Fleet status check[​](#fleet-status-check "Direct link to Fleet status check")

```
You: list all registered applications

Assistant: Registered applications (4):

- payment-service   | id: a1b2c3d4e5f6 | status: UP   | management: http://payment:8080/actuator

- order-service     | id: b2c3d4e5f6a1 | status: UP   | management: http://order:8080/actuator

- checkout-service  | id: c3d4e5f6a1b2 | status: DOWN | management: http://checkout:8080/actuator

- inventory-service | id: d4e5f6a1b2c3 | status: UP   | management: http://inventory:8080/actuator
```

### Debugging a failing service[​](#debugging-a-failing-service "Direct link to Debugging a failing service")

```
You: what is the health of checkout-service?

Assistant: checkout-service health: DOWN

  db: DOWN

  diskSpace: UP



You: get the last 50 log lines for checkout-service

Assistant: Last 50 lines of checkout-service log:

  ...

  ERROR 2026-05-17 09:12:43 - Connection refused: jdbc:postgresql://db:5432/checkout



You: restart checkout-service

Assistant: checkout-service restart initiated successfully.
```

### Metrics investigation[​](#metrics-investigation "Direct link to Metrics investigation")

```
You: list metrics for payment-service

Assistant: Available metrics for payment-service (42):

- jvm.memory.used

- jvm.memory.max

- system.cpu.usage

- http.server.requests

...



You: get the jvm.memory.used metric for payment-service

Assistant: payment-service — jvm.memory.used:

  VALUE: 1258291200 bytes
```

### Inspecting configuration[​](#inspecting-configuration "Direct link to Inspecting configuration")

```
You: list the env properties for payment-service filtered by datasource

Assistant: Environment for payment-service (filtered by "datasource"):



[application.yml] (2):

  spring.datasource.url = jdbc:postgresql://db:5432/payment

  spring.datasource.username = payment



You: what is the HELLO env variable for payment-service?

Assistant: payment-service — HELLO:

  value: world

  source: systemEnvironment
```

### Configuration refresh[​](#configuration-refresh "Direct link to Configuration refresh")

```
You: refresh the configuration for inventory-service

Assistant: Configuration refreshed for inventory-service. Changed keys: ["app.feature.newFlow","app.cache.ttl"]
```

## Requirements in Monitored Applications[​](#requirements-in-monitored-applications "Direct link to Requirements in Monitored Applications")

Certain tools require additional setup in the monitored applications:

| Tool                                               | Requirement                                                                                                                                                         |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get-logs`                                         | `logging.file.name` or `logging.file.path` configured; `logfile` actuator endpoint exposed                                                                          |
| `get-env` / `list-env`                             | `env` actuator endpoint exposed. Values are masked (`******`) unless `management.endpoint.env.show-values` is set to `ALWAYS` or `WHEN_AUTHORIZED`                  |
| `restart-application`                              | `management.endpoint.restart.enabled=true`; restart actuator endpoint exposed                                                                                       |
| `refresh-configuration`                            | Spring Cloud Context on classpath (`spring-cloud-starter`); `refresh` endpoint exposed                                                                              |
| `list-loggers` / `get-logger` / `set-logger-level` | `loggers` actuator endpoint exposed                                                                                                                                 |
| `get-thread-dump`                                  | `threaddump` actuator endpoint exposed                                                                                                                              |
| `get-http-exchanges`                               | An `HttpExchangeRepository` bean (e.g. `InMemoryHttpExchangeRepository`); `httpexchanges` actuator endpoint exposed                                                 |
| `get-scheduled-tasks`                              | `scheduledtasks` actuator endpoint exposed                                                                                                                          |
| `list-caches`                                      | `caches` actuator endpoint exposed; application must use Spring's cache abstraction                                                                                 |
| `list-beans`                                       | `beans` actuator endpoint exposed                                                                                                                                   |
| `get-info`                                         | `info` actuator endpoint exposed; content comes from the application's info contributors (e.g. `build-info` goal of the Spring Boot build plugin, `git.properties`) |
| All read tools                                     | Actuator endpoints exposed: `management.endpoints.web.exposure.include=*`                                                                                           |

application.yml (monitored application)

```
management:

  endpoints:

    web:

      exposure:

        include: "*"

  endpoint:

    health:

      show-details: ALWAYS

    restart:

      enabled: true

logging:

  file:

    name: "logs/my-application.log"
```

note

The MCP tools read instances directly from the `InstanceRepository`, so an `InstanceFilter` does **not** hide instances from MCP tools.

## Security[​](#security "Direct link to Security")

By default, MCP endpoints are open. For production deployments, restrict access via Spring Security.

The MCP starters do not bring Spring Security. Add `spring-boot-starter-security` to the server and register a `SecurityWebFilterChain` that protects `/mcp`:

SecurityConfiguration.java

```
import org.springframework.context.annotation.Bean;

import org.springframework.context.annotation.Configuration;

import org.springframework.security.config.Customizer;

import org.springframework.security.config.annotation.web.reactive.EnableWebFluxSecurity;

import org.springframework.security.config.web.server.ServerHttpSecurity;

import org.springframework.security.web.server.SecurityWebFilterChain;



@Configuration(proxyBeanMethods = false)

@EnableWebFluxSecurity

public class SecurityConfiguration {



	@Bean

	public SecurityWebFilterChain securityWebFilterChain(ServerHttpSecurity http) {

		return http

				.authorizeExchange((auth) -> auth

						.pathMatchers("/mcp", "/mcp/**").authenticated()

						.anyExchange().permitAll())

				.httpBasic(Customizer.withDefaults())

				.csrf(ServerHttpSecurity.CsrfSpec::disable)

				.build();

	}



}
```

This snippet is a standalone configuration and does not extend any existing Spring Boot Admin security setup. It only protects `/mcp`; the UI and the registration endpoint stay open. To protect the whole server as well, use `.anyExchange().authenticated()` instead, but then clients must authenticate when registering (`spring.boot.admin.client.username` / `spring.boot.admin.client.password`) and the UI requires a login form. See [Server Authentication](/4.2.0-SNAPSHOT/docs/security/server-authentication.md) and the [Security](/4.2.0-SNAPSHOT/docs/security/.md) overview for a complete setup.

Define the Basic-auth user on the server:

application.yml

```
spring:

  security:

    user:

      name: mcp

      password: change-me
```

Then pass credentials in the MCP client configuration. `SBA_BASIC_AUTH` must contain the Base64 encoding of `username:password`, for example `export SBA_BASIC_AUTH=$(printf 'mcp:change-me' | base64)`:

opencode.json

```
{

  "mcp": {

    "spring-boot-admin": {

      "type": "remote",

      "url": "http://localhost:8080/mcp",

      "headers": {

        "Authorization": "Basic {env:SBA_BASIC_AUTH}"

      }

    }

  }

}
```

## Configuration Reference[​](#configuration-reference "Direct link to Configuration Reference")

| Property                                      | Default | Description                                                                                                                                                                                        |
| --------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `spring.boot.admin.mcp.enabled`               | `false` | Register the Spring Boot Admin MCP tools (the `/mcp` endpoint itself is controlled by `spring.ai.mcp.server.enabled`)                                                                              |
| `spring.boot.admin.mcp.timeout`               | `450ms` | Timeout for actuator calls made by MCP tools                                                                                                                                                       |
| `spring.boot.admin.mcp.thread-dump-timeout`   | `10s`   | Timeout for `/actuator/threaddump` calls, which can be slower than standard endpoints                                                                                                              |
| `spring.boot.admin.mcp.read-only`             | `false` | Read-only mode. When `true`, no write tool (`restart-application`, `refresh-configuration`, `set-logger-level`) is registered, regardless of the `tools.*` flags                                   |
| `spring.boot.admin.mcp.tools.enabled`         | `true`  | Global default for all tool categories. When `false`, every category is disabled unless its individual flag explicitly overrides it to `true`.                                                     |
| `spring.boot.admin.mcp.tools.applications`    | `true`  | Register the `list-applications` tool                                                                                                                                                              |
| `spring.boot.admin.mcp.tools.health`          | `true`  | Register the `get-health` and `get-status` tools                                                                                                                                                   |
| `spring.boot.admin.mcp.tools.metrics`         | `true`  | Register the `list-metrics` and `get-metrics` tools                                                                                                                                                |
| `spring.boot.admin.mcp.tools.env`             | `true`  | Register the `get-env` and `list-env` tools                                                                                                                                                        |
| `spring.boot.admin.mcp.tools.logs`            | `true`  | Register the `get-logs` tool                                                                                                                                                                       |
| `spring.boot.admin.mcp.tools.operations`      | –       | **Deprecated** since 4.1.6, use `spring.boot.admin.mcp.read-only`. `false` is equivalent to `read-only=true`; an explicit `true` acts as the default for `restart`, `refresh`, and `logger-levels` |
| `spring.boot.admin.mcp.tools.restart`         | `true`  | Register the write tool `restart-application`                                                                                                                                                      |
| `spring.boot.admin.mcp.tools.refresh`         | `true`  | Register the write tool `refresh-configuration`                                                                                                                                                    |
| `spring.boot.admin.mcp.tools.loggers`         | `true`  | Register the `list-loggers`, `get-logger`, and `set-logger-level` tools                                                                                                                            |
| `spring.boot.admin.mcp.tools.logger-levels`   | `true`  | Register the write tool `set-logger-level` (also requires `loggers`)                                                                                                                               |
| `spring.boot.admin.mcp.tools.thread-dump`     | `true`  | Register the `get-thread-dump` tool                                                                                                                                                                |
| `spring.boot.admin.mcp.tools.http-exchanges`  | `true`  | Register the `get-http-exchanges` tool                                                                                                                                                             |
| `spring.boot.admin.mcp.tools.scheduled-tasks` | `true`  | Register the `get-scheduled-tasks` tool                                                                                                                                                            |
| `spring.boot.admin.mcp.tools.caches`          | `true`  | Register the `list-caches` tool                                                                                                                                                                    |
| `spring.boot.admin.mcp.tools.beans`           | `true`  | Register the `list-beans` tool                                                                                                                                                                     |
| `spring.boot.admin.mcp.tools.info`            | `true`  | Register the `get-info` tool                                                                                                                                                                       |

The `spring.boot.admin.mcp.tools.*` flags toggle tool availability **on the Spring Boot Admin server** —

a disabled category is never advertised to MCP clients. They are independent of the monitored applications' `management.endpoint.*.enabled` settings, which are enforced at runtime by each target application (a call to a disabled endpoint simply returns an error).

Use `spring.boot.admin.mcp.tools.enabled=false` to disable all tool categories at once, then selectively re-enable individual categories with their specific flag. For example, to expose only health and metrics tools:

```
spring.boot.admin.mcp.tools.enabled: false

spring.boot.admin.mcp.tools.health: true

spring.boot.admin.mcp.tools.metrics: true
```

For a read-only monitoring deployment, set `spring.boot.admin.mcp.read-only=true`. This suppresses every tool that changes the state of a monitored application (`restart-application`, `refresh-configuration`, and `set-logger-level`) and cannot be overridden by individual `tools.*` flags. The deprecated `spring.boot.admin.mcp.tools.operations=false` has the same effect. Read-only tools such as `list-loggers` and `get-logger` remain available. Changes take effect on server restart.

```
spring.boot.admin.mcp.read-only=true
```

## Sample Application[​](#sample-application "Direct link to Sample Application")

A runnable sample combining the Web UI and MCP server is available at `spring-boot-admin-samples/spring-boot-admin-sample-mcp`. Build the project once, then start it with:

```
./mvnw clean install -DskipTests

./mvnw spring-boot:run -pl spring-boot-admin-samples/spring-boot-admin-sample-mcp
```

The Web UI is available at `http://localhost:8080` and the MCP endpoint at `http://localhost:8080/mcp`.
