---
sidebar_position: 30
sidebar_custom_props:
  icon: 'shield'
---

# CSRF Protection

Configure Cross-Site Request Forgery (CSRF) protection for Spring Boot Admin while allowing client registration.

## Overview

Spring Boot Admin Server needs CSRF protection for the web UI, but must exempt certain endpoints:

- `/instances` - Client registration endpoint (POST)
- `/instances/*` - Client deregistration endpoint (DELETE)
- `/actuator/**` - Admin Server's own actuator endpoints

```mermaid
graph TB
    A["**Browser Admin UI**<br/>• Sends CSRF token in requests<br/>• Token stored in XSRF-TOKEN cookie<br/>• Angular/React reads cookie and sends X-XSRF-TOKEN header"] --> B["**Spring Boot Admin Server**<br/>• Validates CSRF token for UI requests<br/>• Exempts /instances endpoint client registration<br/>• Exempts the server's own /actuator/**"]
    C["**Client Application**<br/>• Registers without CSRF token<br/>• Uses HTTP POST to /instances"] --> B
```

---

## Why CSRF Protection?

CSRF attacks trick authenticated users into performing unwanted actions:

1. User logs into Admin Server in their browser
2. User visits malicious website
3. Malicious website sends request to Admin Server using user's session
4. Without CSRF protection, the request succeeds

**CSRF tokens prevent this**:

- Each request requires a unique token
- Tokens are tied to the user's session
- Malicious websites cannot obtain valid tokens

---

## CSRF Configuration

### Complete Example

```java
package com.example.admin;

import jakarta.servlet.DispatcherType;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.www.BasicAuthenticationFilter;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;

import de.codecentric.boot.admin.server.config.AdminServerProperties;

import static org.springframework.http.HttpMethod.DELETE;
import static org.springframework.http.HttpMethod.POST;

@Configuration
public class SecurityConfig {

    private final AdminServerProperties adminServer;

    public SecurityConfig(AdminServerProperties adminServer) {
        this.adminServer = adminServer;
    }

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        http
            .authorizeHttpRequests(auth -> auth
                .requestMatchers(PathPatternRequestMatcher.withDefaults()
                    .matcher(adminServer.path("/assets/**")))
                .permitAll()
                .requestMatchers(PathPatternRequestMatcher.withDefaults()
                    .matcher(adminServer.path("/login")))
                .permitAll()
                // Admin Server's own health/info (for load balancers)
                .requestMatchers(PathPatternRequestMatcher.withDefaults()
                    .matcher("/actuator/health"))
                .permitAll()
                .requestMatchers(PathPatternRequestMatcher.withDefaults()
                    .matcher("/actuator/info"))
                .permitAll()
                // Async dispatches are already authorized (spring-security#11027)
                .dispatcherTypeMatchers(DispatcherType.ASYNC)
                .permitAll()
                .anyRequest().authenticated()
            )
            .formLogin(formLogin -> formLogin
                .loginPage(adminServer.path("/login"))
            )
            .httpBasic(Customizer.withDefaults());

        // Custom CSRF filter to expose token to JavaScript (see "Custom CSRF Filter" below)
        http.addFilterAfter(new CustomCsrfFilter(), BasicAuthenticationFilter.class);

        // CSRF configuration
        http.csrf(csrf -> csrf
            // Use cookie-based token repository (accessible to JavaScript)
            .csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())
            // Use attribute-based token handler
            .csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler())
            // Exempt specific endpoints
            .ignoringRequestMatchers(
                // Client registration
                PathPatternRequestMatcher.withDefaults()
                    .matcher(POST, adminServer.path("/instances")),
                // Client deregistration
                PathPatternRequestMatcher.withDefaults()
                    .matcher(DELETE, adminServer.path("/instances/*")),
                // Admin Server's own actuator
                PathPatternRequestMatcher.withDefaults()
                    .matcher("/actuator/**")
            )
        );

        return http.build();
    }
}
```

---

## Custom CSRF Filter

The Admin UI (JavaScript) needs access to the CSRF token. Create a filter to expose it:

```java
package com.example.admin;

import java.io.IOException;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.WebUtils;

public class CustomCsrfFilter extends OncePerRequestFilter {

    public static final String CSRF_COOKIE_NAME = "XSRF-TOKEN";

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain)
            throws ServletException, IOException {

        // Get CSRF token from request attributes
        CsrfToken csrf = (CsrfToken) request.getAttribute(CsrfToken.class.getName());

        if (csrf != null) {
            Cookie cookie = WebUtils.getCookie(request, CSRF_COOKIE_NAME);
            String token = csrf.getToken();

            // Set cookie if not present or token changed
            if (cookie == null || token != null && !token.equals(cookie.getValue())) {
                cookie = new Cookie(CSRF_COOKIE_NAME, token);
                cookie.setPath("/");
                response.addCookie(cookie);
            }
        }

        filterChain.doFilter(request, response);
    }
}
```

**What this does**:

1. Extracts CSRF token from Spring Security
2. Stores it in a cookie named `XSRF-TOKEN`
3. Cookie is **not** HTTP-only (JavaScript can read it)
4. Admin UI reads cookie and includes token in requests

---

## How CSRF Works in Admin Server

### 1. User Opens Admin UI

```
GET / HTTP/1.1
```

**Response**:

```
HTTP/1.1 200 OK
Set-Cookie: XSRF-TOKEN=abc123; Path=/
Set-Cookie: JSESSIONID=xyz789; Path=/; HttpOnly

<!DOCTYPE html>
<html>...</html>
```

### 2. JavaScript Makes Request

Admin UI JavaScript reads `XSRF-TOKEN` cookie and sends it in header:

```javascript
fetch('/instances/123/actuator/info', {
  method: 'GET',
  headers: {
    'X-XSRF-TOKEN': 'abc123'  // From cookie
  },
  credentials: 'same-origin'
})
```

**HTTP Request**:

```
GET /instances/123/actuator/info HTTP/1.1
X-XSRF-TOKEN: abc123
Cookie: XSRF-TOKEN=abc123; JSESSIONID=xyz789
```

### 3. Spring Security Validates Token

Spring Security compares:

- Token from `X-XSRF-TOKEN` header
- Token from `XSRF-TOKEN` cookie

If they match, request is allowed.

### 4. Client Registration (Exempted)

Client applications register **without** CSRF token:

```
POST /instances HTTP/1.1
Content-Type: application/json

{
  "name": "my-service",
  "healthUrl": "http://localhost:8081/actuator/health"
}
```

This works because `/instances` is in `ignoringRequestMatchers`.

---

## Cookie vs Session Token Repository

### Cookie-Based (Recommended for SPA)

```java
.csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())
```

**Pros**:

- JavaScript can read token from cookie
- Works with Single Page Applications (SPA)
- Stateless (no server-side session storage)

**Cons**:

- Cookie not HTTP-only (accessible to JavaScript)
- Requires custom filter to set cookie

### Session-Based (Default)

```java
.csrfTokenRepository(new HttpSessionCsrfTokenRepository())
```

**Pros**:

- More secure (token not exposed to JavaScript)
- Simpler configuration

**Cons**:

- Requires server-side session
- Harder to use with SPA frameworks

**Spring Boot Admin requires cookie-based** because the UI is a JavaScript SPA.

---

## Exempted Endpoints

### Client Registration

```java
.ignoringRequestMatchers(
    PathPatternRequestMatcher.withDefaults()
        .matcher(POST, adminServer.path("/instances")),
    PathPatternRequestMatcher.withDefaults()
        .matcher(DELETE, adminServer.path("/instances/*"))
)
```

**Why?**

- Client applications don't have CSRF tokens
- They register/deregister via simple HTTP POST/DELETE
- Registering clients do not use a browser session, so they cannot send a CSRF token

:::warning
This chain also enables form login with a `JSESSIONID` session. A browser that is logged in to the Admin Server can
be driven cross-site against `POST /instances` and `DELETE /instances/*`, because these requests are not checked for a CSRF
token. Keep the exemptions as narrow as possible (exact method and path), and set `SameSite=Lax` or `Strict` on the
session cookie (e.g. `server.servlet.session.cookie.same-site=lax`). Prefer separate credentials (HTTP Basic) for registering clients.
:::

### Actuator Endpoints

```java
.ignoringRequestMatchers(
    PathPatternRequestMatcher.withDefaults()
        .matcher("/actuator/**")
)
```

**Why?**

- Admin Server's own health checks
- Load balancers, monitoring tools access these

The CSRF exemption only skips the token check, not authentication. Only `/actuator/health` and `/actuator/info` are
permitted without credentials in the example above; all other `/actuator/**` requests still require authentication.

This exemption only covers the Admin Server's **own** actuator. The client actuator endpoints that the UI proxies under
`/instances/*/actuator/**` are not matched by `/actuator/**` and need no exemption: the UI sends the CSRF token
from the `XSRF-TOKEN` cookie in the `X-XSRF-TOKEN` header (see [Testing CSRF Protection](#testing-csrf-protection)).

:::warning
The exemption applies to all methods, including state-changing actuator endpoints (e.g. `POST /actuator/loggers/*`,
`POST /actuator/shutdown` if exposed). Because the same chain uses form login sessions, a logged-in browser can be driven
cross-site against them. Use `SameSite` cookies, expose only the endpoints you need, or restrict the exemption to
safe methods or specific paths.
:::

---

## Context Path Support

If using a custom context path:

```yaml
spring:
  boot:
    admin:
      context-path: /admin
```

Use `adminServer.path()` to include context path automatically:

```java
PathPatternRequestMatcher.withDefaults()
    .matcher(POST, adminServer.path("/instances"))
```

This becomes `/admin/instances` automatically.

`adminServer.path()` only applies to Spring Boot Admin's own paths. The Admin Server's own actuator is not moved by
`spring.boot.admin.context-path`, so keep matching it with plain `"/actuator/**"` (adapt it if you change
`management.endpoints.web.base-path` or `server.servlet.context-path`).

---

## Testing CSRF Protection

### Test UI Request (Requires Token)

**Without token**:

```bash
curl -X POST http://localhost:8080/instances/4711/actuator/loggers/ROOT \
  -H "Content-Type: application/json" \
  -d '{"configuredLevel": "DEBUG"}' \
  -H "Cookie: JSESSIONID=abc123"
```

**Response**: `403 Forbidden`

**With token**:

```bash
curl -X POST http://localhost:8080/instances/4711/actuator/loggers/ROOT \
  -H "Content-Type: application/json" \
  -d '{"configuredLevel": "DEBUG"}' \
  -H "Cookie: JSESSIONID=abc123; XSRF-TOKEN=def456" \
  -H "X-XSRF-TOKEN: def456"
```

**Response**: `204 No Content` (the instance id `4711` is a placeholder)

### Test Client Registration (Exempted)

```bash
curl -u admin:password -X POST http://localhost:8080/instances \
  -H "Content-Type: application/json" \
  -d '{
    "name": "test-service",
    "healthUrl": "http://localhost:8081/actuator/health"
  }'
```

**Response**: `201 Created` (no CSRF token needed, but authentication is still required; without credentials the response is `401 Unauthorized`)

### Test Actuator (Exempted)

```bash
curl http://localhost:8080/actuator/health
```

**Response**: `200 OK` (`/actuator/health` is permitted without credentials in the example above)

```bash
curl -u admin:password -X POST http://localhost:8080/actuator/loggers/ROOT \
  -H "Content-Type: application/json" \
  -d '{"configuredLevel": "DEBUG"}'
```

**Response**: `204 No Content` (no CSRF token needed, but authentication is required)

---

## Disable CSRF (Not Recommended)

For development/testing only:

```java
@Bean
@Profile("dev")
public SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
    http
        .authorizeHttpRequests(/* ... */)
        .csrf(csrf -> csrf.disable());  // Disable CSRF

    return http.build();
}
```

**Only disable CSRF for development and testing.**

---

## SameSite Cookie Attribute

Enhance CSRF protection with SameSite cookies:

```yaml
server:
  servlet:
    session:
      cookie:
        same-site: strict
```

**Options**:

- `strict`: Cookie only sent for same-site requests (most secure)
- `lax`: Cookie sent for top-level navigation
- `none`: Cookie sent for all requests (requires `secure=true`)

Spring Boot does not set a default: without `server.servlet.session.cookie.same-site`, no `SameSite` attribute is
sent and the browser's own default applies.

**Recommendation**: Set `lax` or `strict` explicitly. `lax` allows direct navigation to the Admin Server.

---

## Troubleshooting

### Issue: 403 Forbidden on all requests

**Cause**: CSRF token missing or invalid.

**Check**:

1. Cookie is set:

   ```bash
   curl -i http://localhost:8080/
   ```

   Should see `Set-Cookie: XSRF-TOKEN=...`

2. Custom CSRF filter is registered:

   ```java
   http.addFilterAfter(new CustomCsrfFilter(), BasicAuthenticationFilter.class)
   ```

3. Token repository is cookie-based:

   ```java
   .csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())
   ```

### Issue: Client registration fails with 403 or 401

**Cause**: `/instances` endpoint not exempted from CSRF. The `CsrfFilter` rejects the request with `403`; if the forwarded `/error` page also requires authentication, the client sees `401` instead.

**Solution**: Add to `ignoringRequestMatchers`:

```java
.csrf(csrf -> csrf
    .ignoringRequestMatchers(
        PathPatternRequestMatcher.withDefaults()
            .matcher(POST, adminServer.path("/instances")),
        PathPatternRequestMatcher.withDefaults()
            .matcher(DELETE, adminServer.path("/instances/*"))
    )
)
```

### Issue: Token cookie not accessible to JavaScript

**Cause**: Cookie is HTTP-only.

**Solution**: Use `withHttpOnlyFalse()`:

```java
.csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())
```

### Issue: Token changes unexpectedly

**Cause**: `CookieCsrfTokenRepository` keeps the token in the cookie and only generates a new one when none is stored. The
token is replaced, for example, when the cookie is cleared or expires, or when the repository is cleared on login/logout
(session fixation protection and `CsrfAuthenticationStrategy`). Read the current value from the cookie on every request
instead of caching it in JavaScript.

### Issue: CSRF protection not working with context path

**Cause**: Matchers don't include context path.

**Solution**: Use `adminServer.path()`:

```java
PathPatternRequestMatcher.withDefaults()
    .matcher(POST, adminServer.path("/instances"))
```

Not:

```java
new AntPathRequestMatcher("/instances", POST.name())
```

---

## Advanced Configuration

### Custom Token Header/Parameter Names

The header and parameter names are handed to the UI through the `_csrf` request attribute (`sba-settings.js`), so
you can change them on the repository:

```java
CookieCsrfTokenRepository repository = CookieCsrfTokenRepository.withHttpOnlyFalse();
repository.setHeaderName("X-MY-CSRF-TOKEN");
repository.setParameterName("_csrf");

http.csrf(csrf -> csrf
    .csrfTokenRepository(repository)
)
```

:::warning
Do not rename the cookie. The Admin UI only reads the cookie `XSRF-TOKEN` (for the logout form and, through
Axios, for the request header). `CustomCsrfFilter` must keep writing `XSRF-TOKEN`, otherwise UI `POST` requests and
logout are rejected with `403`.
:::

### Conditional CSRF Protection

Exempt only what you must, based on path and method, for example:

```java
http.csrf(csrf -> csrf
    .ignoringRequestMatchers(
        PathPatternRequestMatcher.withDefaults().matcher(POST, adminServer.path("/instances"))
    )
)
```

:::warning
Do not disable CSRF based on request headers such as `Accept: application/json` or `X-Requested-With`. Browsers let
any website send these headers cross-site (`Accept` is CORS-safelisted, and `X-Requested-With` can be set by attackers
where CORS is permissive), so a header-based matcher can be bypassed. Base exemptions on path, method or authentication
type (e.g. requests authenticated with HTTP Basic or a bearer token instead of a session cookie).
:::

### Multiple Security Filter Chains

The Admin Server does not expose a separate `/api/**` namespace: the UI and the registration endpoints share the same
paths (`/instances`, `/applications`, ...). Splitting them into several filter chains is therefore usually not
necessary. Use one `SecurityFilterChain` with the CSRF exemptions shown in the
[complete example](#complete-example) instead. If you add further chains for your own endpoints, give them a
`securityMatcher` on those paths and leave the Admin Server chain without a `securityMatcher` (and with the lowest
precedence), so it still covers everything else.

---

## Best Practices

1. **Always enable CSRF** when deploying
2. **Use cookie-based repository** for JavaScript SPAs
3. **Exempt only necessary endpoints** (client registration, actuator)
4. **Use SameSite cookies** for additional protection
5. **Test CSRF protection** before deploying
6. **Use HTTPS** to prevent token theft
7. **Rotate session IDs** after login
8. **Monitor for CSRF attacks** in logs

---

## Complete Working Example

**SecurityConfig.java**:

```java
package com.example.admin;

import java.util.UUID;

import jakarta.servlet.DispatcherType;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.SavedRequestAwareAuthenticationSuccessHandler;
import org.springframework.security.web.authentication.www.BasicAuthenticationFilter;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;

import de.codecentric.boot.admin.server.config.AdminServerProperties;

import static org.springframework.http.HttpMethod.DELETE;
import static org.springframework.http.HttpMethod.POST;

@Configuration
public class SecurityConfig {

    private final AdminServerProperties adminServer;

    public SecurityConfig(AdminServerProperties adminServer) {
        this.adminServer = adminServer;
    }

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        SavedRequestAwareAuthenticationSuccessHandler successHandler =
            new SavedRequestAwareAuthenticationSuccessHandler();
        successHandler.setTargetUrlParameter("redirectTo");
        successHandler.setDefaultTargetUrl(adminServer.path("/"));

        http
            .authorizeHttpRequests(auth -> auth
                .requestMatchers(PathPatternRequestMatcher.withDefaults()
                    .matcher(adminServer.path("/assets/**")))
                .permitAll()
                .requestMatchers(PathPatternRequestMatcher.withDefaults()
                    .matcher(adminServer.path("/login")))
                .permitAll()
                .requestMatchers(PathPatternRequestMatcher.withDefaults()
                    .matcher("/actuator/info"))
                .permitAll()
                .requestMatchers(PathPatternRequestMatcher.withDefaults()
                    .matcher("/actuator/health"))
                .permitAll()
                // Async dispatches are already authorized (spring-security#11027)
                .dispatcherTypeMatchers(DispatcherType.ASYNC)
                .permitAll()
                .anyRequest().authenticated()
            )
            .formLogin(formLogin -> formLogin
                .loginPage(adminServer.path("/login"))
                .successHandler(successHandler)
            )
            .logout(logout -> logout
                .logoutUrl(adminServer.path("/logout"))
            )
            .httpBasic(Customizer.withDefaults());

        http.addFilterAfter(new CustomCsrfFilter(), BasicAuthenticationFilter.class)
            .csrf(csrf -> csrf
                .csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())
                .csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler())
                .ignoringRequestMatchers(
                    PathPatternRequestMatcher.withDefaults()
                        .matcher(POST, adminServer.path("/instances")),
                    PathPatternRequestMatcher.withDefaults()
                        .matcher(DELETE, adminServer.path("/instances/*")),
                    PathPatternRequestMatcher.withDefaults()
                        .matcher("/actuator/**")
                )
            );

        http.rememberMe(rememberMe -> rememberMe
            .key(UUID.randomUUID().toString())
            .tokenValiditySeconds(1209600)
        );

        return http.build();
    }

    @Bean
    public InMemoryUserDetailsManager userDetailsService(PasswordEncoder passwordEncoder) {
        UserDetails user = User.builder()
            .username("admin")
            .password(passwordEncoder.encode(System.getenv("ADMIN_PASSWORD")))
            .roles("ADMIN")
            .build();

        return new InMemoryUserDetailsManager(user);
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }
}
```

**CustomCsrfFilter.java** (same as shown earlier).

---

## See Also

- [Server Authentication](./10-server-authentication.md) - Configure Spring Security
- [Actuator Security](./20-actuator-security.md) - Secure client endpoints
- [SSRF Protection](./40-ssrf-protection.md) - Block SSRF attacks via the instance registration endpoint
- [Spring Security CSRF Documentation](https://docs.spring.io/spring-security/reference/servlet/exploits/csrf.html)
