---
sidebar_position: 1
sidebar_custom_props:
  icon: 'shield'
---

# Security

Spring Boot Admin Server and Client can be secured using Spring Security. This section covers all aspects of securing
your Spring Boot Admin deployment.

## Security Overview

A complete Spring Boot Admin deployment has multiple security concerns:

```mermaid
graph TD
    A[User Browser] -->|1 Login to Admin UI| B["Spring Boot Admin Server<br/>• Form login + HTTP Basic authentication<br/>• CSRF protection for UI<br/>• Remember-me functionality"]
    B -->|2 Access actuator endpoints| C["Client Application Instance<br/>• Secured actuator endpoints<br/>• Client provides credentials via metadata<br/>• Server authenticates using instance-auth"]
```

## Security Layers

### 1. Admin Server Security

Protect the Admin UI and API endpoints:

- **Authentication**: Form login for UI, HTTP Basic for API clients
- **Authorization**: Role-based access control
- **CSRF Protection**: Protect against Cross-Site Request Forgery
- **Session Management**: Remember-me functionality

**See**: [Server Authentication](./10-server-authentication.md)

### 2. Actuator Endpoint Security

Secure the client application's actuator endpoints:

- **Spring Security**: Protect actuator with authentication
- **Credentials Sharing**: Pass credentials to Admin Server via metadata
- **Per-Service Auth**: Different credentials per service

**See**: [Actuator Security](./20-actuator-security.md)

### 3. CSRF Protection

Configure CSRF tokens for Admin UI while allowing client registration:

- **Cookie-based CSRF**: JavaScript-friendly token repository
- **Exempted Endpoints**: Allow `/instances` registration without CSRF (keep exemptions narrow and use `SameSite` cookies, as session-authenticated browsers remain exposed to them)
- **Custom CSRF Filter**: Make token available to JavaScript

**See**: [CSRF Protection](./30-csrf-protection.md)

### 4. SSRF Protection

Prevent Server-Side Request Forgery via the instance registration API:

- **IP Range Blocking**: Reject private/internal addresses in registered URLs
- **Scheme Allowlist**: Permit only `http` and `https`
- **Allowlist Override**: Explicitly permit intranet services by IP address or CIDR range
- **Connection-time Filtering**: Refuse outbound connections to blocked addresses in the HTTP client (skipped when the application declares its own `ClientHttpConnector`, see [SSRF Protection](./40-ssrf-protection.md))

**See**: [SSRF Protection](./40-ssrf-protection.md)

### 5. Mutual TLS (Optional)

Enhanced security with client certificates:

- **mTLS Between Server and Clients**: Mutual authentication
- **Certificate Validation**: Trust only specific clients
- **SSL Configuration**: Keystore and truststore setup

---

## Quick Start Examples

### Minimal Secured Server

```yaml
spring:
  security:
    user:
      name: admin
      password: ${ADMIN_PASSWORD}
```

```java
@Configuration
public class SecurityConfig {

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        http.authorizeHttpRequests(auth -> auth
                .requestMatchers("/assets/**").permitAll()
                .requestMatchers("/login").permitAll()
                .dispatcherTypeMatchers(DispatcherType.ASYNC).permitAll()
                .anyRequest().authenticated()
            )
            .formLogin(formLogin -> formLogin.loginPage("/login"))
            .httpBasic(Customizer.withDefaults());

        // CustomCsrfFilter: see CSRF Protection
        http.addFilterAfter(new CustomCsrfFilter(), BasicAuthenticationFilter.class)
            .csrf(csrf -> csrf
                .csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())
                .csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler())
                .ignoringRequestMatchers(
                    PathPatternRequestMatcher.withDefaults().matcher(HttpMethod.POST, "/instances"),
                    PathPatternRequestMatcher.withDefaults().matcher(HttpMethod.DELETE, "/instances/*"),
                    PathPatternRequestMatcher.withDefaults().matcher("/actuator/**")
                ));

        return http.build();
    }
}
```

This is a condensed version without a context path. See [Server Authentication](./10-server-authentication.md#complete-security-configuration)
for the complete configuration including `CustomCsrfFilter` and imports.

### Client with Secured Actuator

**Client Configuration**:

```yaml
spring:
  boot:
    admin:
      client:
        url: http://admin-server:8080
        instance:
          metadata:
            user.name: actuator
            user.password: ${ACTUATOR_PASSWORD}

  security:
    user:
      name: actuator
      password: ${ACTUATOR_PASSWORD}

management:
  endpoints:
    web:
      exposure:
        include: "*"
```

:::warning
With only `spring.security.user`, Boot's default chain keeps CSRF enabled and the Admin Server sends Basic credentials
without a CSRF token, so write operations from the UI on proxied actuator endpoints (e.g. `POST /actuator/loggers/ROOT`)
fail with `403 Forbidden`; `GET` works. See [Actuator Security](./20-actuator-security.md#write-operations-with-csrf).
:::

**Server Configuration**: No additional configuration is needed. The Admin Server uses the credentials from the
instance metadata. (`spring.boot.admin.instance-auth.enabled` defaults to `true` and only governs the property-based
credentials `default-user-name`, `default-password` and `service-map`.)

---

## Security Checklist

Use this checklist to ensure your deployment is secure:

### Admin Server

- [ ] Enable Spring Security
- [ ] Use strong passwords (externalize via environment variables)
- [ ] Configure form login for UI access
- [ ] Enable HTTP Basic for API/programmatic access
- [ ] Configure CSRF protection with exemptions for `/instances`
- [ ] Enable SSRF protection (`spring.boot.admin.ssrf-protection.enabled=true`)
- [ ] Set up remember-me with secure random key
- [ ] Use HTTPS for deployments
- [ ] Restrict access by IP (if applicable)
- [ ] Configure session timeout
- [ ] Audit authentication attempts

### Client Applications

- [ ] Secure actuator endpoints with Spring Security
- [ ] Pass actuator credentials via metadata (`user.name`, `user.password`)
- [ ] Use strong actuator passwords
- [ ] Limit exposed actuator endpoints to necessary ones
- [ ] Use HTTPS for actuator if possible
- [ ] Verify Admin Server certificate (if using HTTPS)
- [ ] Consider mutual TLS for high-security environments

### Network Security

- [ ] Use HTTPS for all communication
- [ ] Configure firewalls to restrict Admin Server access
- [ ] Use VPN or private networks when possible
- [ ] Enable mutual TLS if required
- [ ] Monitor for suspicious access patterns

---

## Common Security Scenarios

### Scenario 1: Development Environment

**Goal**: Simple security for local development.

```yaml
# Admin Server
spring:
  security:
    user:
      name: user
      password: password
```

No actuator security needed in development. Note that this setup does not support client registration or the full UI:
Spring Boot's default filter chain enforces CSRF without issuing the `XSRF-TOKEN` cookie the UI reads, so UI `POST`
requests, logout and `POST /instances` fail with `403`. Use the
[complete configuration](./10-server-authentication.md#complete-security-configuration) for a working setup.

### Scenario 2: Production with Role-Based Access

**Goal**: Different roles for read-only (`USER`) and admin (`ADMIN`) users. These are application-defined Spring
Security roles, not built-in Spring Boot Admin roles; see [Server Authentication](./10-server-authentication.md#role-based-access-control)
for the detailed example. `USER` can view most things but cannot send
state-changing requests through the actuator proxy, delete applications or read sensitive actuator endpoints (`logfile`,
`heapdump`, `threaddump`, `env`, `configprops`). The whole Jolokia / MBeans view requires `ADMIN` as well: the UI loads
the MBean tree with `GET .../jolokia/list` and reads or writes attributes with `POST`. Permitting only `POST` for `USER`
is not enough, and permitting both would let `USER` write MBean attributes and invoke MBean operations. `GET` requests to
`*/actuator/jolokia/**` can expose system properties and environment data and are restricted to `ADMIN`. The `CLIENT`
user is for registering Spring Boot Admin Clients.

```java
@Configuration
public class SecurityConfig {

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        http.authorizeHttpRequests(auth -> auth
                .requestMatchers("/assets/**", "/login").permitAll()
                .dispatcherTypeMatchers(DispatcherType.ASYNC).permitAll()
                .requestMatchers(HttpMethod.POST, "/instances").hasAnyRole("CLIENT", "ADMIN")
                .requestMatchers(HttpMethod.DELETE, "/instances/*").hasAnyRole("CLIENT", "ADMIN")
                .requestMatchers(
                    "/instances/*/actuator/logfile", "/applications/*/actuator/logfile",
                    "/instances/*/actuator/heapdump", "/applications/*/actuator/heapdump",
                    "/instances/*/actuator/threaddump", "/applications/*/actuator/threaddump",
                    "/instances/*/actuator/env/**", "/applications/*/actuator/env/**",
                    "/instances/*/actuator/configprops/**", "/applications/*/actuator/configprops/**").hasRole("ADMIN")
                .requestMatchers(HttpMethod.GET,
                    "/instances/*/actuator/jolokia/**", "/applications/*/actuator/jolokia/**").hasRole("ADMIN")
                .requestMatchers(HttpMethod.DELETE, "/applications/*").hasRole("ADMIN")
                .requestMatchers(HttpMethod.POST, "/instances/*/actuator/**", "/applications/*/actuator/**").hasRole("ADMIN")
                .requestMatchers(HttpMethod.PUT, "/instances/*/actuator/**", "/applications/*/actuator/**").hasRole("ADMIN")
                .requestMatchers(HttpMethod.PATCH, "/instances/*/actuator/**", "/applications/*/actuator/**").hasRole("ADMIN")
                .requestMatchers(HttpMethod.DELETE, "/instances/*/actuator/**", "/applications/*/actuator/**").hasRole("ADMIN")
                .anyRequest().hasAnyRole("ADMIN", "USER")
            )
            .formLogin(formLogin -> formLogin.loginPage("/login"))
            .httpBasic(Customizer.withDefaults());

        // CustomCsrfFilter: see CSRF Protection
        http.addFilterAfter(new CustomCsrfFilter(), BasicAuthenticationFilter.class)
            .csrf(csrf -> csrf
                .csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())
                .csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler())
                .ignoringRequestMatchers(
                    PathPatternRequestMatcher.withDefaults().matcher(HttpMethod.POST, "/instances"),
                    PathPatternRequestMatcher.withDefaults().matcher(HttpMethod.DELETE, "/instances/*"),
                    PathPatternRequestMatcher.withDefaults().matcher("/actuator/**")
                ));

        return http.build();
    }

    @Bean
    public UserDetailsService userDetailsService(PasswordEncoder encoder) {
        UserDetails admin = User.builder()
            .username("admin")
            .password(encoder.encode(System.getenv("ADMIN_PASSWORD")))
            .roles("ADMIN")
            .build();

        UserDetails user = User.builder()
            .username("viewer")
            .password(encoder.encode(System.getenv("VIEWER_PASSWORD")))
            .roles("USER")
            .build();

        UserDetails client = User.builder()
            .username("client")
            .password(encoder.encode(System.getenv("SBA_CLIENT_PASSWORD")))
            .roles("CLIENT")
            .build();

        return new InMemoryUserDetailsManager(admin, user, client);
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }
}
```

### Scenario 3: Kubernetes with Service Accounts

**Goal**: Discover services in Kubernetes and secure the Admin Server.

```yaml
# Admin Server
spring:
  boot:
    admin:
      discovery:
        enabled: true # default
  security:
    user:
      name: admin
      password: ${ADMIN_PASSWORD}
```

Discovery requires a `DiscoveryClient` (e.g. Spring Cloud Kubernetes). Spring Boot Admin does not use Kubernetes service
accounts or OAuth2 client credentials to authenticate against the monitored services. If the services' actuator endpoints
are secured, pass credentials via instance metadata or the service's own configuration, see
[Actuator Security](./20-actuator-security.md).

### Scenario 4: Different Credentials per Service

**Goal**: Use unique credentials for each client service.

**Admin Server**:

```yaml
spring:
  boot:
    admin:
      instance-auth:
        enabled: true
        service-map:
          service-a:
            user-name: service-a-actuator
            user-password: ${SERVICE_A_PASSWORD}
          service-b:
            user-name: service-b-actuator
            user-password: ${SERVICE_B_PASSWORD}
        default-user-name: default-actuator
        default-password: ${DEFAULT_PASSWORD}
```

**Client (Service A)**:

```yaml
spring:
  application:
    name: service-a

  security:
    user:
      name: service-a-actuator
      password: ${SERVICE_A_PASSWORD}
```

---

## Best Practices

### 1. Externalize Secrets

Never hardcode passwords. Use environment variables or secret management:

```yaml
spring:
  security:
    user:
      name: ${ADMIN_USER:admin}
      password: ${ADMIN_PASSWORD}
```

**Docker**:

```bash
docker run -e ADMIN_PASSWORD=secret123 my-admin-server
```

**Kubernetes Secret**:

```yaml
apiVersion: v1
kind: Secret
metadata:
  name: admin-credentials
type: Opaque
data:
  password: c2VjcmV0MTIz  # base64 encoded
```

### 2. Use Strong Passwords

- Minimum 16 characters
- Mix of uppercase, lowercase, numbers, symbols
- Use password generators
- Rotate regularly

### 3. Limit Actuator Exposure

Only expose necessary endpoints:

```yaml
management:
  endpoints:
    web:
      exposure:
        include: health,info,metrics,loggers
```

### 4. Enable HTTPS

Use TLS for all communication:

```yaml
server:
  port: 8443
  ssl:
    enabled: true
    key-store: classpath:keystore.p12
    key-store-password: ${KEYSTORE_PASSWORD}
    key-store-type: PKCS12
```

### 5. Monitor Security Events

Log authentication attempts and failures:

```yaml
logging:
  level:
    org.springframework.security: DEBUG
    de.codecentric.boot.admin: DEBUG
```

---

## Security Headers

Configure security headers for the Admin UI:

Add the following `headers(...)` customization to the `SecurityFilterChain` bean of your existing security
configuration (do not declare a second chain with only headers, as it would not authenticate any request):

```java
http.headers(headers -> headers
    .contentSecurityPolicy(csp -> csp
        .policyDirectives("default-src 'self'; " +
            "script-src 'self' 'unsafe-inline'; " +
            "style-src 'self' 'unsafe-inline'; " +
            "img-src 'self' data:; " +
            "font-src 'self' data:")
    )
    .frameOptions(frame -> frame.sameOrigin())
    .xssProtection(xss -> xss.headerValue(XXssProtectionHeaderWriter.HeaderValue.ENABLED_MODE_BLOCK))
    .httpStrictTransportSecurity(hsts -> hsts
        .includeSubDomains(true)
        .maxAgeInSeconds(31536000)
    )
);
```

---

## Troubleshooting

### Issue: 401 Unauthorized when accessing instances

**Cause**: Admin Server doesn't have credentials to access actuator endpoints.

**Solution**: Add credentials to instance metadata:

```yaml
spring:
  boot:
    admin:
      client:
        instance:
          metadata:
            user.name: actuator
            user.password: ${ACTUATOR_PASSWORD}
```

### Issue: CSRF token errors on client registration

**Cause**: CSRF protection blocking `/instances` endpoint.

**Solution**: Exempt registration endpoints from CSRF:

```java
.csrf(csrf -> csrf
    .ignoringRequestMatchers(
        PathPatternRequestMatcher.withDefaults().matcher(POST, "/instances"),
        PathPatternRequestMatcher.withDefaults().matcher(DELETE, "/instances/*"),
        PathPatternRequestMatcher.withDefaults().matcher("/actuator/**")
    )
)
```

### Issue: Login page not loading

**Cause**: Login page assets blocked by security.

**Solution**: Permit access to assets and login:

```java
.authorizeHttpRequests(auth -> auth
    .requestMatchers("/assets/**", "/login").permitAll()
    .anyRequest().authenticated()
)
```

### Issue: Remember-me not working

**Cause**: No `UserDetailsService` configured.

**Solution**: Add `UserDetailsService` bean:

```java
@Bean
public InMemoryUserDetailsManager userDetailsService(PasswordEncoder encoder) {
    UserDetails user = User.builder()
        .username("admin")
        .password(encoder.encode("password"))
        .roles("ADMIN")
        .build();
    return new InMemoryUserDetailsManager(user);
}
```

---

## Next Steps

- [Server Authentication](./10-server-authentication.md) - Secure Admin Server with Spring Security
- [Actuator Security](./20-actuator-security.md) - Secure client actuator endpoints
- [CSRF Protection](./30-csrf-protection.md) - Configure CSRF for UI and API
- [SSRF Protection](./40-ssrf-protection.md) - Block SSRF attacks via instance registration

---

## See Also

- [Server Configuration](../02-server/01-server.mdx)
- [Client Configuration](../03-client/10-client-features.md)
- [Spring Security Documentation](https://docs.spring.io/spring-security/reference/index.html)
