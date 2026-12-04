# SSRF Protection

Spring Boot Admin Server includes opt-in protection against Server-Side Request Forgery (SSRF) attacks that can be triggered through the instance registration API.

## The Risk[​](#the-risk "Direct link to The Risk")

When a Spring Boot application registers with the Admin Server, it sends a `POST /instances` request containing `healthUrl`, `managementUrl`, and `serviceUrl`. The Admin Server immediately begins making outbound HTTP requests to those URLs to poll health status and discover actuator endpoints. It also exposes a proxy at `/instances/{id}/actuator/**` that forwards requests verbatim to the registered management URL.

Without authentication or URL validation on `POST /instances`, an attacker can:

1. Register a fake instance pointing to `http://169.254.169.254/latest/meta-data/` (AWS IMDSv1)
2. The Admin Server polls the metadata endpoint automatically and stores the response
3. The attacker retrieves the response — including IAM credentials — through the actuator proxy

This applies to loopback addresses, RFC 1918 private ranges, and any internal service reachable from the server's network, not just cloud metadata endpoints.

warning

SSRF protection is **disabled by default** to avoid breaking existing deployments where the Admin Server legitimately communicates with services on private IP ranges. Enable it explicitly and use `allowed-cidrs` or a custom `InetAddressFilter` bean named `ssrfInetAddressFilter` for any intranet services that need to register.

***

## Enabling SSRF Protection[​](#enabling-ssrf-protection "Direct link to Enabling SSRF Protection")

Add the following to your `application.yml`:

```
spring:

  boot:

    admin:

      ssrf-protection:

        enabled: true
```

When enabled, all URLs submitted during instance registration (`healthUrl`, `managementUrl`, `serviceUrl`) are validated before the instance is stored. In addition, the HTTP client used for all outbound requests to registered instances (health polling, actuator proxy) refuses connections to blocked addresses, unless the application declares its own `ClientHttpConnector`. See [Two Layers of Protection](#two-layers-of-protection).

***

## What Gets Blocked[​](#what-gets-blocked "Direct link to What Gets Blocked")

When protection is enabled, address filtering is delegated to Spring Boot's [`InetAddressFilter`](https://docs.spring.io/spring-boot/4.1/api/java/org/springframework/boot/http/client/InetAddressFilter.html). The default filter (`InetAddressFilter.externalAddresses()`) blocks all non-external addresses, including:

| Category                    | Examples                                                               |
| --------------------------- | ---------------------------------------------------------------------- |
| Loopback                    | `localhost`, `127.0.0.1`, `127.x.x.x`, `::1`                           |
| Link-local (cloud metadata) | `169.254.0.0/16` — includes AWS IMDSv1 (`169.254.169.254`), GCP, Azure |
| RFC 1918 Class A            | `10.0.0.0/8`                                                           |
| RFC 1918 Class B            | `172.16.0.0/12` (172.16.x – 172.31.x)                                  |
| RFC 1918 Class C            | `192.168.0.0/16`                                                       |
| IPv6 link-local             | `fe80::/10`                                                            |
| IPv6 unique-local           | `fc00::/7` (fc and fd prefixes)                                        |
| Unspecified address         | `0.0.0.0`                                                              |
| Disallowed schemes          | Anything other than `http` and `https` (e.g. `file://`, `ftp://`)      |

Registration attempts targeting any of these are rejected with an `SsrfProtectionException`, and outbound connections to such addresses are refused by the HTTP client with a `FilteredHostException`. The exact HTTP status returned to the caller is not specified here.

note

At registration, hostnames are **resolved via DNS** during validation, so a public hostname that currently resolves to a private IP is also blocked. Hostnames that cannot be resolved at registration time are accepted, because the service may not be running yet; they are checked by the connection-time filter when a connection is actually attempted.

***

## Allowing Internal Services[​](#allowing-internal-services "Direct link to Allowing Internal Services")

If your Admin Server legitimately needs to reach services on private addresses — for example in an on-premises or Kubernetes cluster deployment — you have two options:

### Option 1: Configuration properties (recommended)[​](#option-1-configuration-properties-recommended "Direct link to Option 1: Configuration properties (recommended)")

Add entries to `allowed-cidrs`. Both individual IP addresses and CIDR subnet masks are supported for IPv4 and IPv6. These ranges are ORed with the default `externalAddresses()` filter, so public addresses always remain reachable.

**Single host** (exact IP address):

```
spring:

  boot:

    admin:

      ssrf-protection:

        enabled: true

        allowed-cidrs:

          - "192.168.1.100"      # single host, equivalent to 192.168.1.100/32
```

**Subnet** (CIDR mask):

```
spring:

  boot:

    admin:

      ssrf-protection:

        enabled: true

        allowed-cidrs:

          - "192.168.1.0/24"     # all hosts in 192.168.1.x
```

**Multiple ranges** (subnets, whole classes, IPv6):

```
spring:

  boot:

    admin:

      ssrf-protection:

        enabled: true

        allowed-cidrs:

          - "192.168.1.0/24"     # single subnet

          - "10.0.0.0/8"         # entire RFC 1918 Class A

          - "172.16.0.0/12"      # entire RFC 1918 Class B

          - "fd00::/8"           # IPv6 unique-local range
```

### Option 2: Custom `InetAddressFilter` bean[​](#option-2-custom-inetaddressfilter-bean "Direct link to option-2-custom-inetaddressfilter-bean")

For more control, expose an `InetAddressFilter` bean named `ssrfInetAddressFilter`. It replaces the auto-configured filter entirely (including `allowed-cidrs`). A bean with a different name does not replace it: with SSRF protection enabled there would then be two `InetAddressFilter` beans, and Spring Boot's `HttpClientAutoConfiguration`, which resolves a single `InetAddressFilter`, fails with a `NoUniqueBeanDefinitionException`.

note

The `InetAddressFilter` bean is also picked up by Spring Boot's auto-configured HTTP clients (`HttpClientSettings`), so it applies to other outbound HTTP calls of the Admin Server as well, not only to calls to registered instances.

```
import org.springframework.boot.http.client.InetAddressFilter;

import org.springframework.context.annotation.Bean;

import org.springframework.context.annotation.Configuration;



@Configuration

public class SsrfConfig {



    @Bean

    public InetAddressFilter ssrfInetAddressFilter() {

        return InetAddressFilter.externalAddresses()

            .or("10.0.0.0/8")       // pod CIDR

            .or("172.16.0.0/12");   // service CIDR

    }

}
```

`InetAddressFilter` supports CIDR notation for both IPv4 and IPv6, and can be composed with `.or()`, `.and()`, and `.andNot()`. See the [Spring Boot reference documentation](https://docs.spring.io/spring-boot/4.1/reference/io/rest-client.html#io.rest-client.global-configuration.inetaddress-filtering) for the full API.

***

## Allowing Additional Schemes[​](#allowing-additional-schemes "Direct link to Allowing Additional Schemes")

By default only `http` and `https` are permitted. To add a custom scheme:

```
spring:

  boot:

    admin:

      ssrf-protection:

        enabled: true

        allowed-schemes:

          - http

          - https

          - grpc
```

***

## Configuration Reference[​](#configuration-reference "Direct link to Configuration Reference")

| Property                                            | Type           | Default       | Description                                                                                                                                          |
| --------------------------------------------------- | -------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `spring.boot.admin.ssrf-protection.enabled`         | `boolean`      | `false`       | Enable SSRF URL validation                                                                                                                           |
| `spring.boot.admin.ssrf-protection.allowed-schemes` | `Set<String>`  | `http, https` | URL schemes that are permitted                                                                                                                       |
| `spring.boot.admin.ssrf-protection.allowed-cidrs`   | `List<String>` | *(empty)*     | IP addresses or CIDR ranges (IPv4 and IPv6) that are permitted in addition to public addresses. Examples: `192.168.1.0/24`, `10.0.0.0/8`, `fd00::/8` |

For finer-grained control over address filtering, expose a custom `InetAddressFilter` bean (see [Allowing Internal Services](#allowing-internal-services)).

***

## Providing a Custom Validator[​](#providing-a-custom-validator "Direct link to Providing a Custom Validator")

Override the entire `SsrfUrlValidator` bean to implement fully custom logic. The `ssrfInetAddressFilter` bean only exists if `spring.boot.admin.ssrf-protection.enabled=true`, so the example falls back to the default filter:

```
import de.codecentric.boot.admin.server.utils.SsrfUrlValidator;

import de.codecentric.boot.admin.server.config.AdminServerProperties;

import org.springframework.beans.factory.ObjectProvider;

import org.springframework.boot.http.client.InetAddressFilter;

import org.springframework.context.annotation.Bean;

import org.springframework.context.annotation.Configuration;



@Configuration

public class CustomSsrfConfig {



    @Bean

    public SsrfUrlValidator ssrfUrlValidator(AdminServerProperties properties,

                                             ObjectProvider<InetAddressFilter> inetAddressFilter) {

        return new SsrfUrlValidator(properties.getSsrfProtection(),

            inetAddressFilter.getIfAvailable(InetAddressFilter::externalAddresses));

    }

}
```

***

## Two Layers of Protection[​](#two-layers-of-protection "Direct link to Two Layers of Protection")

SSRF protection works on two layers:

1. **Registration (`POST /instances`)** — `healthUrl`, `managementUrl`, and `serviceUrl` are checked against the allowed schemes and the `InetAddressFilter` before the instance is stored. Violations raise an `SsrfProtectionException` and the registration is rejected.

2. **Connection time** — The HTTP client used to contact registered instances (health polling, actuator proxy `/instances/{id}/actuator/**`) is configured with the same `InetAddressFilter`. With the Reactor connector, Spring Boot Admin builds the client itself; for any other auto-configured `ClientHttpConnectorBuilder`, Spring Boot builds the default connector with the `HttpClientSettings` that carry the filter, so the layer then depends on that HTTP client library supporting the filter. This layer is skipped if the application declares its own `ClientHttpConnector` bean (e.g. to use a proxy). In that case only the registration check applies, unless your own connector applies an address filter. Connections to blocked addresses fail with a `FilteredHostException`, which also covers hostnames that were unresolvable at registration or whose DNS records changed later. The proxy itself only validates the relative request path, which carries no host.

***

## Additional Hardening[​](#additional-hardening "Direct link to Additional Hardening")

SSRF protection alone is not sufficient for a publicly accessible Admin Server. Combine it with:

* **Authentication on `POST /instances`** — The most effective mitigation. See [Server Authentication](/4.2.0-SNAPSHOT/docs/security/server-authentication.md).
* **AWS IMDSv2** — Require a `PUT` request with a TTL header to obtain a metadata token, which the Admin Server cannot provide without explicit support.
* **Network egress controls** — Firewall rules or security groups that prevent the Admin Server's outbound traffic from reaching metadata endpoints and internal services.
* **VPC/private network isolation** — Run the Admin Server in a subnet that has no route to sensitive internal services.

***

## See Also[​](#see-also "Direct link to See Also")

* [Server Authentication](/4.2.0-SNAPSHOT/docs/security/server-authentication.md) - Require authentication before instance registration
* [CSRF Protection](/4.2.0-SNAPSHOT/docs/security/csrf-protection.md) - Protect the registration endpoint against cross-origin forged requests
