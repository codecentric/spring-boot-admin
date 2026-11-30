# Foster Security

Since there are several approaches on solving authentication and authorization in distributed web applications Spring Boot Admin doesn't ship a default one. By default `spring-boot-admin-server-ui` provides a login page and a logout button.

First add Spring Security to your server, as `spring-boot-admin-starter-server` does not bring it:

```
<dependency>

    <groupId>org.springframework.boot</groupId>

    <artifactId>spring-boot-starter-security</artifactId>

</dependency>
```

A Spring Security configuration for your server could look like this:

note

The following configuration is for the servlet stack only. For a WebFlux (reactive) server see the security configuration in [Reactive Sample](/4.1.4-SNAPSHOT/docs/samples/sample-reactive.md) and [Server Authentication](/4.1.4-SNAPSHOT/docs/security/server-authentication.md).

SecuritySecureConfig.java

```


import java.io.IOException;

import java.util.UUID;



import jakarta.servlet.DispatcherType;

import jakarta.servlet.FilterChain;

import jakarta.servlet.ServletException;

import jakarta.servlet.http.Cookie;

import jakarta.servlet.http.HttpServletRequest;

import jakarta.servlet.http.HttpServletResponse;

import org.springframework.context.annotation.Bean;

import org.springframework.context.annotation.Configuration;

import org.springframework.http.HttpMethod;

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

import org.springframework.security.web.csrf.CsrfToken;

import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;

import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;

import org.springframework.web.filter.OncePerRequestFilter;

import org.springframework.web.util.WebUtils;



import de.codecentric.boot.admin.server.config.AdminServerProperties;



@Configuration(proxyBeanMethods = false)

public class SecuritySecureConfig {



	private final AdminServerProperties adminServer;



	public SecuritySecureConfig(AdminServerProperties adminServer) {

		this.adminServer = adminServer;

	}



	@Bean

	protected SecurityFilterChain filterChain(HttpSecurity http) throws Exception {

		SavedRequestAwareAuthenticationSuccessHandler successHandler = new SavedRequestAwareAuthenticationSuccessHandler();

		successHandler.setTargetUrlParameter("redirectTo");

		successHandler.setDefaultTargetUrl(this.adminServer.path("/"));



		http.authorizeHttpRequests((authorizeRequests) -> authorizeRequests //

						.requestMatchers(PathPatternRequestMatcher.withDefaults()

								.matcher(this.adminServer.path("/assets/**")))

						.permitAll() // (1)

						.requestMatchers(PathPatternRequestMatcher.withDefaults()

								.matcher("/actuator/info"))

						.permitAll()

						.requestMatchers(PathPatternRequestMatcher.withDefaults()

								.matcher("/actuator/health"))

						.permitAll()

						.requestMatchers(PathPatternRequestMatcher.withDefaults()

								.matcher(this.adminServer.path("/login")))

						.permitAll()

						.dispatcherTypeMatchers(DispatcherType.ASYNC)

						.permitAll() // https://github.com/spring-projects/spring-security/issues/11027

						.anyRequest()

						.authenticated()) // (2)

				.formLogin(

						(formLogin) -> formLogin.loginPage(this.adminServer.path("/login")).successHandler(successHandler)) // (3)

				.logout((logout) -> logout.logoutUrl(this.adminServer.path("/logout")))

				.httpBasic(Customizer.withDefaults()); // (4)



		http.addFilterAfter(new CustomCsrfFilter(), BasicAuthenticationFilter.class) // (5)

				.csrf((csrf) -> csrf.csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())

						.csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler())

						.ignoringRequestMatchers(

								PathPatternRequestMatcher.withDefaults()

										.matcher(HttpMethod.POST, this.adminServer.path("/instances")), // (6)

								PathPatternRequestMatcher.withDefaults()

										.matcher(HttpMethod.DELETE, this.adminServer.path("/instances/*")), // (6)

								PathPatternRequestMatcher.withDefaults()

										.matcher("/actuator/**") // (7)

						));



		http.rememberMe((rememberMe) -> rememberMe.key(UUID.randomUUID().toString()).tokenValiditySeconds(1209600));



		return http.build();



	}



	// Required to provide UserDetailsService for "remember functionality"

	@Bean

	public InMemoryUserDetailsManager userDetailsService(PasswordEncoder passwordEncoder) {

		UserDetails user = User.withUsername("user").password(passwordEncoder.encode("password")).roles("USER").build();

		return new InMemoryUserDetailsManager(user);

	}



	@Bean

	public PasswordEncoder passwordEncoder() {

		return new BCryptPasswordEncoder();

	}



	public static class CustomCsrfFilter extends OncePerRequestFilter {



		public static final String CSRF_COOKIE_NAME = "XSRF-TOKEN";



		@Override

		protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,

				FilterChain filterChain) throws ServletException, IOException {

			CsrfToken csrf = (CsrfToken) request.getAttribute(CsrfToken.class.getName());

			if (csrf != null) {

				Cookie cookie = WebUtils.getCookie(request, CSRF_COOKIE_NAME);

				String token = csrf.getToken();

				if (cookie == null || token != null && !token.equals(cookie.getValue())) {

					cookie = new Cookie(CSRF_COOKIE_NAME, token);

					cookie.setPath("/");

					response.addCookie(cookie);

				}

			}

			filterChain.doFilter(request, response);

		}



	}



}
```

1. Grants public access to all static assets and the login page.
2. Every other request must be authenticated.
3. Configures login and logout.
4. Enables HTTP-Basic support. This is needed for the Spring Boot Admin Client to register.
5. Enables CSRF-Protection using Cookies
6. Disables CSRF-Protection for the endpoint the Spring Boot Admin Client uses to (de-)register. This is needed because clients authenticate with HTTP Basic and don't send a CSRF token.
7. Disables CSRF-Protection for the actuator endpoints, which are called by non-browser clients as well.

warning

The same filter chain also enables form login, which creates a session (`JSESSIONID`). A browser with a logged-in session is therefore still exposed to cross-site requests against the exempted endpoints (e.g. `POST /instances`, `DELETE /instances/*`, `POST /actuator/**`). Consider setting `SameSite` on the session cookie, or restrict the exemptions further (e.g. only for requests carrying an `Authorization` header).

In case you use the Spring Boot Admin Client, it needs the credentials for accessing the server:

application.yml

```
spring.boot.admin.client:

  username: user

  password: password
```

For a complete sample look at [spring-boot-admin-sample-servlet](https://github.com/codecentric/spring-boot-admin/tree/master/spring-boot-admin-samples/spring-boot-admin-sample-servlet/).

note

If you protect the /instances endpoint don't forget to configure the username and password on your SBA-Client using spring.boot.admin.client.username and spring.boot.admin.client.password.

## Securing Client Actuator Endpoints[​](#securing-client-actuator-endpoints "Direct link to Securing Client Actuator Endpoints")

When the actuator endpoints are secured using HTTP Basic authentication the SBA Server needs credentials to access them. You can submit the credentials in the metadata when registering the application. The `BasicAuthHttpHeaderProvider` then uses this metadata to add the `Authorization` header to access your application's actuator endpoints. You can provide your own `HttpHeadersProvider` to alter the behaviour (e.g. add some decryption) or add extra headers.

note

The SBA Server masks certain metadata in the HTTP interface to prevent leaking of sensitive information.

warning

You should configure HTTPS for your SBA Server or (service registry) when transferring credentials via the metadata.

warning

When using Spring Cloud Discovery, you must be aware that anybody who can query your service registry can obtain the credentials.

tip

When using this approach the SBA Server decides whether the user can access the registered applications. There are more complex solutions possible (using OAuth2) to let the clients decide if the user can access the endpoints. Implement this with your own `HttpHeadersProvider` that acquires a token and adds it as a bearer token. See [Server Authentication](/4.1.4-SNAPSHOT/docs/security/server-authentication.md) for the server side and [Actuator Security](/4.1.4-SNAPSHOT/docs/security/actuator-security.md) for the client side. Runnable example projects live in [spring-boot-admin-runtime-playground](https://github.com/codecentric/spring-boot-admin-runtime-playground).

### SBA Client[​](#sba-client "Direct link to SBA Client")

application.yml

```
spring.boot.admin.client:

  url: http://localhost:8080

  instance:

    metadata:

      user.name: ${spring.security.user.name}

      user.password: ${spring.security.user.password}
```

### SBA Server[​](#sba-server "Direct link to SBA Server")

You can specify credentials via configuration properties in your admin server.

tip

You can use this in conjunction with [spring-cloud-kubernetes](https://cloud.spring.io/spring-cloud-kubernetes/1.1.x/reference/html/#secrets-propertysource) to pull credentials from [secrets](https://kubernetes.io/docs/concepts/configuration/secret/).

To enable pulling credentials from properties the `spring.boot.admin.instance-auth.enabled` property must be `true` ( default).

note

If your clients provide credentials via metadata (i.e., via service annotations), that metadata will be used instead of the properties.

You can provide a default username and password by setting `spring.boot.admin.instance-auth.default-user-name` and `spring.boot.admin.instance-auth.default-password`. Optionally you can provide credentials for specific services ( by name) using the `spring.boot.admin.instance-auth.service-map.*.user-name` pattern, replacing `*` with the service name.

application.yml

```
spring.boot.admin:

  instance-auth:

    enabled: true

    default-user-name: "${some.user.name.from.secret}"

    default-password: "${some.user.password.from.secret}"

    service-map:

      my-first-service-to-monitor:

        user-name: "${some.user.name.from.secret}"

        user-password: "${some.user.password.from.secret}"

      my-second-service-to-monitor:

        user-name: "${some.user.name.from.secret}"

        user-password: "${some.user.password.from.secret}"
```

### Eureka[​](#eureka "Direct link to Eureka")

application.yml

```
eureka:

  instance:

    metadata-map:

      user.name: ${spring.security.user.name}

      user.password: ${spring.security.user.password}
```

### Consul[​](#consul "Direct link to Consul")

application.yml

```
spring.cloud.consul:

  discovery:

    metadata:

      user-name: ${spring.security.user.name}

      user-password: ${spring.security.user.password}
```

warning

Consul does not allow dots (".") in metadata keys, use dashes instead.

## CSRF on Actuator Endpoints[​](#csrf-on-actuator-endpoints "Direct link to CSRF on Actuator Endpoints")

Some of the actuator endpoints (e.g. `/loggers`) support POST requests. Ignoring `/actuator/**` for CSRF protection only applies to the Admin Server's own actuator, for example when it is called by tools that do not send a CSRF token. The client endpoints that the UI proxies under `/instances/*/actuator/**` are not matched by `/actuator/**` and need no exemption: the UI sends the CSRF token from the `XSRF-TOKEN` cookie in the `X-XSRF-TOKEN` header.

SecuritySecureConfig.java

```
http.csrf((csrf) -> csrf

	.ignoringRequestMatchers(PathPatternRequestMatcher.withDefaults().matcher("/actuator/**")));
```

Optionally add this to the `csrf` configuration of the `SecurityFilterChain` shown above (and combine it with any other `ignoringRequestMatchers` you already use, e.g. for `/instances`).
