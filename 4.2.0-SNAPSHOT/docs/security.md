# Security

Spring Boot Admin Server and Client can be secured using Spring Security. This section covers all aspects of securing your Spring Boot Admin deployment.

## Security Overview[​](#security-overview "Direct link to Security Overview")

A complete Spring Boot Admin deployment has multiple security concerns:

<!-- -->

## Security Layers[​](#security-layers "Direct link to Security Layers")

### 1. Admin Server Security[​](#1-admin-server-security "Direct link to 1. Admin Server Security")

Protect the Admin UI and API endpoints:

* **Authentication**: Form login for UI, HTTP Basic for API clients
* **Authorization**: Role-based access control
* **CSRF Protection**: Protect against Cross-Site Request Forgery
* **Session Management**: Remember-me functionality

**See**: [Server Authentication](/4.2.0-SNAPSHOT/docs/security/server-authentication.md)

### 2. Actuator Endpoint Security[​](#2-actuator-endpoint-security "Direct link to 2. Actuator Endpoint Security")

Secure the client application's actuator endpoints:

* **Spring Security**: Protect actuator with authentication
* **Credentials Sharing**: Pass credentials to Admin Server via metadata
* **Per-Service Auth**: Different credentials per service

**See**: [Actuator Security](/4.2.0-SNAPSHOT/docs/security/actuator-security.md)

### 3. CSRF Protection[​](#3-csrf-protection "Direct link to 3. CSRF Protection")

Configure CSRF tokens for Admin UI while allowing client registration:

* **Cookie-based CSRF**: JavaScript-friendly token repository
* **Exempted Endpoints**: Allow `/instances` registration without CSRF (keep exemptions narrow and use `SameSite` cookies, as session-authenticated browsers remain exposed to them)
* **Custom CSRF Filter**: Make token available to JavaScript

**See**: [CSRF Protection](/4.2.0-SNAPSHOT/docs/security/csrf-protection.md)

### 4. SSRF Protection[​](#4-ssrf-protection "Direct link to 4. SSRF Protection")

Prevent Server-Side Request Forgery via the instance registration API:

* **IP Range Blocking**: Reject private/internal addresses in registered URLs
* **Scheme Allowlist**: Permit only `http` and `https`
* **Allowlist Override**: Explicitly permit intranet services by IP address or CIDR range
* **Connection-time Filtering**: Refuse outbound connections to blocked addresses in the HTTP client (skipped when the application declares its own `ClientHttpConnector`, see [SSRF Protection](/4.2.0-SNAPSHOT/docs/security/ssrf-protection.md))

**See**: [SSRF Protection](/4.2.0-SNAPSHOT/docs/security/ssrf-protection.md)

### 5. Mutual TLS (Optional)[​](#5-mutual-tls-optional "Direct link to 5. Mutual TLS (Optional)")

Enhanced security with client certificates:

* **mTLS Between Server and Clients**: Mutual authentication
* **Certificate Validation**: Trust only specific clients
* **SSL Configuration**: Keystore and truststore setup

***

## Quick Start Examples[​](#quick-start-examples "Direct link to Quick Start Examples")

### Minimal Secured Server[​](#minimal-secured-server "Direct link to Minimal Secured Server")

```
spring:

  security:

    user:

      name: admin

      password: ${ADMIN_PASSWORD}
```

```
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

This is a condensed version without a context path. See [Server Authentication](/4.2.0-SNAPSHOT/docs/security/server-authentication.md#complete-security-configuration) for the complete configuration including `CustomCsrfFilter` and imports.

### Client with Secured Actuator[​](#client-with-secured-actuator "Direct link to Client with Secured Actuator")

**Client Configuration**:

```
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

warning

With only `spring.security.user`, Boot's default chain keeps CSRF enabled and the Admin Server sends Basic credentials without a CSRF token, so write operations from the UI on proxied actuator endpoints (e.g. `POST /actuator/loggers/ROOT`) fail with `403 Forbidden`; `GET` works. See [Actuator Security](/4.2.0-SNAPSHOT/docs/security/actuator-security.md#write-operations-with-csrf).

**Server Configuration**: No additional configuration is needed. The Admin Server uses the credentials from the instance metadata. (`spring.boot.admin.instance-auth.enabled` defaults to `true` and only governs the property-based credentials `default-user-name`, `default-password` and `service-map`.)

***

## Security Checklist[​](#security-checklist "Direct link to Security Checklist")

Use this checklist to ensure your deployment is secure:

### Admin Server[​](#admin-server "Direct link to Admin Server")

* <!-- -->
  Enable Spring Security
* <!-- -->
  Use strong passwords (externalize via environment variables)
* <!-- -->
  Configure form login for UI access
* <!-- -->
  Enable HTTP Basic for API/programmatic access
* <!-- -->
  Configure CSRF protection with exemptions for `/instances`
* <!-- -->
  Enable SSRF protection (`spring.boot.admin.ssrf-protection.enabled=true`)
* <!-- -->
  Set up remember-me with secure random key
* <!-- -->
  Use HTTPS for deployments
* <!-- -->
  Restrict access by IP (if applicable)
* <!-- -->
  Configure session timeout
* <!-- -->
  Audit authentication attempts

### Client Applications[​](#client-applications "Direct link to Client Applications")

* <!-- -->
  Secure actuator endpoints with Spring Security
* <!-- -->
  Pass actuator credentials via metadata (`user.name`, `user.password`)
* <!-- -->
  Use strong actuator passwords
* <!-- -->
  Limit exposed actuator endpoints to necessary ones
* <!-- -->
  Use HTTPS for actuator if possible
* <!-- -->
  Verify Admin Server certificate (if using HTTPS)
* <!-- -->
  Consider mutual TLS for high-security environments

### Network Security[​](#network-security "Direct link to Network Security")

* <!-- -->
  Use HTTPS for all communication
* <!-- -->
  Configure firewalls to restrict Admin Server access
* <!-- -->
  Use VPN or private networks when possible
* <!-- -->
  Enable mutual TLS if required
* <!-- -->
  Monitor for suspicious access patterns

***

## Common Security Scenarios[​](#common-security-scenarios "Direct link to Common Security Scenarios")

### Scenario 1: Development Environment[​](#scenario-1-development-environment "Direct link to Scenario 1: Development Environment")

**Goal**: Simple security for local development.

```
# Admin Server

spring:

  security:

    user:

      name: user

      password: password
```

No actuator security needed in development. Note that this setup does not support client registration or the full UI: Spring Boot's default filter chain enforces CSRF without issuing the `XSRF-TOKEN` cookie the UI reads, so UI `POST` requests, logout and `POST /instances` fail with `403`. Use the [complete configuration](/4.2.0-SNAPSHOT/docs/security/server-authentication.md#complete-security-configuration) for a working setup.

### Scenario 2: Production with Role-Based Access[​](#scenario-2-production-with-role-based-access "Direct link to Scenario 2: Production with Role-Based Access")

**Goal**: Different roles for read-only (`USER`) and admin (`ADMIN`) users. `USER` can view most things but cannot send state-changing requests through the actuator proxy, delete applications or read sensitive actuator endpoints (`logfile`, `heapdump`, `threaddump`, `env`, `configprops`). The whole Jolokia / MBeans view requires `ADMIN` as well: the UI loads the MBean tree with `GET .../jolokia/list` and reads or writes attributes with `POST`. Permitting only `POST` for `USER` is not enough, and permitting both would let `USER` write MBean attributes and invoke MBean operations. `GET` requests to `*/actuator/jolokia/**` can expose system properties and environment data and are restricted to `ADMIN`. The `CLIENT` user is for registering Spring Boot Admin Clients.

```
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

### Scenario 3: Kubernetes with Service Accounts[​](#scenario-3-kubernetes-with-service-accounts "Direct link to Scenario 3: Kubernetes with Service Accounts")

**Goal**: Discover services in Kubernetes and secure the Admin Server.

```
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

Discovery requires a `DiscoveryClient` (e.g. Spring Cloud Kubernetes). Spring Boot Admin does not use Kubernetes service accounts or OAuth2 client credentials to authenticate against the monitored services. If the services' actuator endpoints are secured, pass credentials via instance metadata or the service's own configuration, see [Actuator Security](/4.2.0-SNAPSHOT/docs/security/actuator-security.md).

### Scenario 4: Different Credentials per Service[​](#scenario-4-different-credentials-per-service "Direct link to Scenario 4: Different Credentials per Service")

**Goal**: Use unique credentials for each client service.

**Admin Server**:

```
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

```
spring:

  application:

    name: service-a



  security:

    user:

      name: service-a-actuator

      password: ${SERVICE_A_PASSWORD}
```

***

## Best Practices[​](#best-practices "Direct link to Best Practices")

### 1. Externalize Secrets[​](#1-externalize-secrets "Direct link to 1. Externalize Secrets")

Never hardcode passwords. Use environment variables or secret management:

```
spring:

  security:

    user:

      name: ${ADMIN_USER:admin}

      password: ${ADMIN_PASSWORD}
```

**Docker**:

```
docker run -e ADMIN_PASSWORD=secret123 my-admin-server
```

**Kubernetes Secret**:

```
apiVersion: v1

kind: Secret

metadata:

  name: admin-credentials

type: Opaque

data:

  password: c2VjcmV0MTIz  # base64 encoded
```

### 2. Use Strong Passwords[​](#2-use-strong-passwords "Direct link to 2. Use Strong Passwords")

* Minimum 16 characters
* Mix of uppercase, lowercase, numbers, symbols
* Use password generators
* Rotate regularly

### 3. Limit Actuator Exposure[​](#3-limit-actuator-exposure "Direct link to 3. Limit Actuator Exposure")

Only expose necessary endpoints:

```
management:

  endpoints:

    web:

      exposure:

        include: health,info,metrics,loggers
```

### 4. Enable HTTPS[​](#4-enable-https "Direct link to 4. Enable HTTPS")

Use TLS for all communication:

```
server:

  port: 8443

  ssl:

    enabled: true

    key-store: classpath:keystore.p12

    key-store-password: ${KEYSTORE_PASSWORD}

    key-store-type: PKCS12
```

### 5. Monitor Security Events[​](#5-monitor-security-events "Direct link to 5. Monitor Security Events")

Log authentication attempts and failures:

```
logging:

  level:

    org.springframework.security: DEBUG

    de.codecentric.boot.admin: DEBUG
```

***

## Security Headers[​](#security-headers "Direct link to Security Headers")

Configure security headers for the Admin UI:

Add the following `headers(...)` customization to the `SecurityFilterChain` bean of your existing security configuration (do not declare a second chain with only headers, as it would not authenticate any request):

```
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

***

## Troubleshooting[​](#troubleshooting "Direct link to Troubleshooting")

### Issue: 401 Unauthorized when accessing instances[​](#issue-401-unauthorized-when-accessing-instances "Direct link to Issue: 401 Unauthorized when accessing instances")

**Cause**: Admin Server doesn't have credentials to access actuator endpoints.

**Solution**: Add credentials to instance metadata:

```
spring:

  boot:

    admin:

      client:

        instance:

          metadata:

            user.name: actuator

            user.password: ${ACTUATOR_PASSWORD}
```

### Issue: CSRF token errors on client registration[​](#issue-csrf-token-errors-on-client-registration "Direct link to Issue: CSRF token errors on client registration")

**Cause**: CSRF protection blocking `/instances` endpoint.

**Solution**: Exempt registration endpoints from CSRF:

```
.csrf(csrf -> csrf

    .ignoringRequestMatchers(

        PathPatternRequestMatcher.withDefaults().matcher(POST, "/instances"),

        PathPatternRequestMatcher.withDefaults().matcher(DELETE, "/instances/*"),

        PathPatternRequestMatcher.withDefaults().matcher("/actuator/**")

    )

)
```

### Issue: Login page not loading[​](#issue-login-page-not-loading "Direct link to Issue: Login page not loading")

**Cause**: Login page assets blocked by security.

**Solution**: Permit access to assets and login:

```
.authorizeHttpRequests(auth -> auth

    .requestMatchers("/assets/**", "/login").permitAll()

    .anyRequest().authenticated()

)
```

### Issue: Remember-me not working[​](#issue-remember-me-not-working "Direct link to Issue: Remember-me not working")

**Cause**: No `UserDetailsService` configured.

**Solution**: Add `UserDetailsService` bean:

```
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

***

## Next Steps[​](#next-steps "Direct link to Next Steps")

* [Server Authentication](/4.2.0-SNAPSHOT/docs/security/server-authentication.md) - Secure Admin Server with Spring Security
* [Actuator Security](/4.2.0-SNAPSHOT/docs/security/actuator-security.md) - Secure client actuator endpoints
* [CSRF Protection](/4.2.0-SNAPSHOT/docs/security/csrf-protection.md) - Configure CSRF for UI and API
* [SSRF Protection](/4.2.0-SNAPSHOT/docs/security/ssrf-protection.md) - Block SSRF attacks via instance registration

***

## See Also[​](#see-also "Direct link to See Also")

* [Server Configuration](/4.2.0-SNAPSHOT/docs/server/server.md)
* [Client Configuration](/4.2.0-SNAPSHOT/docs/client/client-features.md)
* [Spring Security Documentation](https://docs.spring.io/spring-security/reference/index.html)
