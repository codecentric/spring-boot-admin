# Servlet Sample

The Servlet sample demonstrates a complete Spring Boot Admin Server deployment using traditional servlet-based Spring MVC. This is the most feature-rich sample, showcasing security, custom UI extensions, notifications, and self-monitoring.

## Overview[​](#overview "Direct link to Overview")

**Location**: `spring-boot-admin-samples/spring-boot-admin-sample-servlet/`

**Features**:

* Traditional servlet-based deployment (Spring MVC)
* Spring Security integration with form login
* Self-monitoring using Admin Client
* Notification filtering and reminders (`FilteringNotifier`, `RemindingNotifier`)
* Custom UI extensions included
* Custom notifier implementation
* HTTP exchange tracking
* Audit event logging
* Custom actuator endpoint
* JMX support via Jolokia

## Prerequisites[​](#prerequisites "Direct link to Prerequisites")

* Java 17 or higher
* Maven 3.9+
* Build the project once from the repository root: `mvn clean install -DskipTests` (see [Build All Samples](/4.1.4-SNAPSHOT/docs/samples/.md#build-all-samples))
* Optional: Mail server (`spring.mail.host` must be configured to use the `MailNotifier`)

## Running the Sample[​](#running-the-sample "Direct link to Running the Sample")

### Quick Start[​](#quick-start "Direct link to Quick Start")

```
cd spring-boot-admin-samples/spring-boot-admin-sample-servlet

mvn spring-boot:run -Dspring-boot.run.profiles=insecure
```

Access the application at: `http://localhost:8080`

The sample has no default profile; use `insecure` (no login) or `secure` (see below).

### With Security Enabled[​](#with-security-enabled "Direct link to With Security Enabled")

```
mvn spring-boot:run -Dspring-boot.run.profiles=secure
```

Credentials are defined in `application-secure.yml`.

**Login Credentials**:

* Username: `user`
* Password: `password`

### Change Port[​](#change-port "Direct link to Change Port")

```
mvn spring-boot:run -Dspring-boot.run.profiles=insecure \

  -Dspring-boot.run.arguments="--server.port=9090 --spring.boot.admin.client.url=http://localhost:9090"
```

The sample has no default profile, so select `insecure` (or `secure`). `spring.boot.admin.client.url` is hard-coded to `http://localhost:8080` in `application.yml` (as are the URIs of the static `SBA` instance), so it must be changed as well for the application to register itself on the new port.

## Project Structure[​](#project-structure "Direct link to Project Structure")

### Dependencies[​](#dependencies "Direct link to Dependencies")

Key dependencies from `pom.xml`:

```
<dependencies>

    <!-- Admin Server -->

    <dependency>

        <groupId>de.codecentric</groupId>

        <artifactId>spring-boot-admin-starter-server</artifactId>

    </dependency>



    <!-- Admin Client (for self-monitoring) -->

    <dependency>

        <groupId>de.codecentric</groupId>

        <artifactId>spring-boot-admin-starter-client</artifactId>

    </dependency>



    <!-- Security -->

    <dependency>

        <groupId>org.springframework.boot</groupId>

        <artifactId>spring-boot-starter-security</artifactId>

    </dependency>



    <!-- Web (Servlet) -->

    <dependency>

        <groupId>org.springframework.boot</groupId>

        <artifactId>spring-boot-starter-webmvc</artifactId>

    </dependency>



    <!-- Notifications -->

    <dependency>

        <groupId>org.springframework.boot</groupId>

        <artifactId>spring-boot-starter-mail</artifactId>

    </dependency>



    <!-- Session Management -->

    <dependency>

        <groupId>org.springframework.session</groupId>

        <artifactId>spring-session-jdbc</artifactId>

    </dependency>



    <!-- Custom UI Extensions -->

    <dependency>

        <groupId>de.codecentric</groupId>

        <artifactId>spring-boot-admin-sample-custom-ui</artifactId>

    </dependency>

</dependencies>
```

### Main Application Class[​](#main-application-class "Direct link to Main Application Class")

SpringBootAdminServletApplication.java

```
@SpringBootApplication

@EnableAdminServer

@EnableCaching

public class SpringBootAdminServletApplication {



    public static void main(String[] args) {

        SpringApplication app = new SpringApplication(

            SpringBootAdminServletApplication.class

        );

        app.setApplicationStartup(new BufferingApplicationStartup(1500));

        app.run(args);

    }



    @Bean

    public CustomNotifier customNotifier(InstanceRepository repository) {

        return new CustomNotifier(repository);

    }



    @Bean

    public HttpHeadersProvider customHttpHeadersProvider() {

        return (instance) -> {

            HttpHeaders httpHeaders = new HttpHeaders();

            httpHeaders.add("X-CUSTOM", "My Custom Value");

            return httpHeaders;

        };

    }



    @Bean

    public InstanceExchangeFilterFunction auditLog() {

        return (instance, request, next) -> next.exchange(request)

            .doOnSubscribe((s) -> {

                if (HttpMethod.DELETE.equals(request.method())

                    || HttpMethod.POST.equals(request.method())) {

                    log.info("{} for {} on {}",

                        request.method(), instance.getId(), request.url());

                }

            });

    }

}
```

**Key Points**:

* `@EnableAdminServer` activates Admin Server functionality
* Custom HTTP headers added to all instance requests
* Audit logging for DELETE/POST operations
* Application startup tracking enabled

## Configuration[​](#configuration "Direct link to Configuration")

### Application Configuration[​](#application-configuration "Direct link to Application Configuration")

application.yml

```
spring:

  application:

    name: spring-boot-admin-sample-servlet



  boot:

    admin:

      client:

        url: http://localhost:8080  # Self-registration

        instance:

          service-host-type: IP

          metadata:

            tags:

              environment: test



management:

  endpoints:

    web:

      exposure:

        include: "*"

  endpoint:

    health:

      show-details: ALWAYS

    shutdown:

      enabled: true

    restart:

      enabled: true



logging:

  file:

    name: "target/boot-admin-sample-servlet.log"

  level:

    de.codecentric: info
```

### Static Instance Configuration[​](#static-instance-configuration "Direct link to Static Instance Configuration")

The sample registers itself as a static instance named `SBA`:

```
spring:

  cloud:

    discovery:

      client:

        simple:

          instances:

            SBA:

              - uri: http://localhost:8080

                metadata:

                  management.context-path: /actuator

                  service-url: http://localhost:8080

                  service-path: /
```

## Security Configuration[​](#security-configuration "Direct link to Security Configuration")

### Spring Security Setup[​](#spring-security-setup "Direct link to Spring Security Setup")

SecuritySecureConfig.java

```
@Profile("secure")

@Configuration(proxyBeanMethods = false)

public class SecuritySecureConfig {



    private final AdminServerProperties adminServer;



    private final SecurityProperties security;



    public SecuritySecureConfig(AdminServerProperties adminServer,

            SecurityProperties security) {

        this.adminServer = adminServer;

        this.security = security;

    }



    @Bean

    protected SecurityFilterChain filterChain(HttpSecurity http)

            throws Exception {

        SavedRequestAwareAuthenticationSuccessHandler successHandler =

            new SavedRequestAwareAuthenticationSuccessHandler();

        successHandler.setTargetUrlParameter("redirectTo");

        successHandler.setDefaultTargetUrl(this.adminServer.path("/"));



        http.authorizeHttpRequests((authorizeRequests) -> authorizeRequests

            .requestMatchers(PathPatternRequestMatcher.withDefaults()

                .matcher(this.adminServer.path("/assets/**")))

                .permitAll()  // Allow static resources

            .requestMatchers(PathPatternRequestMatcher.withDefaults()

                .matcher(this.adminServer.path("/actuator/info")))

                .permitAll()

            .requestMatchers(PathPatternRequestMatcher.withDefaults()

                .matcher(this.adminServer.path("/actuator/health")))

                .permitAll()

            .requestMatchers(PathPatternRequestMatcher.withDefaults()

                .matcher(this.adminServer.path("/login")))

                .permitAll()

            .dispatcherTypeMatchers(DispatcherType.ASYNC)

                .permitAll()  // https://github.com/spring-projects/spring-security/issues/11027

            .anyRequest()

                .authenticated())

            .formLogin((formLogin) -> formLogin

                .loginPage(this.adminServer.path("/login"))

                .successHandler(successHandler))

            .logout((logout) -> logout

                .logoutUrl(this.adminServer.path("/logout")))

            .httpBasic(Customizer.withDefaults());



        // CSRF Configuration

        http.addFilterAfter(new CustomCsrfFilter(), BasicAuthenticationFilter.class)

            .csrf((csrf) -> csrf

                .csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())

                .csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler())

                .ignoringRequestMatchers(

                    PathPatternRequestMatcher.withDefaults()

                        .matcher(POST, this.adminServer.path("/instances")),

                    PathPatternRequestMatcher.withDefaults()

                        .matcher(DELETE, this.adminServer.path("/instances/*")),

                    PathPatternRequestMatcher.withDefaults()

                        .matcher(this.adminServer.path("/actuator/**"))

                ));



        http.rememberMe((rememberMe) -> rememberMe

            .key(UUID.randomUUID().toString())

            .tokenValiditySeconds(1209600));  // 14 days



        return http.build();

    }



    @Bean

    public InMemoryUserDetailsManager userDetailsService(

            PasswordEncoder passwordEncoder) {

        UserDetails user = User.withUsername("user")

            .password(passwordEncoder.encode("password"))

            .roles("USER")

            .build();

        return new InMemoryUserDetailsManager(user);

    }



    @Bean

    public PasswordEncoder passwordEncoder() {

        return new BCryptPasswordEncoder();

    }

}
```

**Security Features**:

1. Form-based login with custom page
2. HTTP Basic authentication support
3. CSRF protection with cookie token repository and `CustomCsrfFilter` (see [Securing Spring Boot Admin Server](/4.1.4-SNAPSHOT/docs/server/security.md) for the filter's source)
4. Remember-me functionality (14 days)
5. Static resources publicly accessible
6. Health/info endpoints publicly accessible

## Custom Notifier[​](#custom-notifier "Direct link to Custom Notifier")

The sample includes a custom notifier implementation:

CustomNotifier.java

```
public class CustomNotifier extends AbstractEventNotifier {



    private static final Logger LOGGER =

        LoggerFactory.getLogger(CustomNotifier.class);



    public CustomNotifier(InstanceRepository repository) {

        super(repository);

    }



    @Override

    protected Mono<Void> doNotify(InstanceEvent event, Instance instance) {

        return Mono.fromRunnable(() -> {

            if (event instanceof InstanceStatusChangedEvent statusChangedEvent) {

                LOGGER.info("Instance {} ({}) is {}",

                    instance.getRegistration().getName(),

                    event.getInstance(),

                    statusChangedEvent.getStatusInfo().getStatus());

            } else {

                LOGGER.info("Instance {} ({}) {}",

                    instance.getRegistration().getName(),

                    event.getInstance(),

                    event.getType());

            }

        });

    }

}
```

### Notifier Configuration[​](#notifier-configuration "Direct link to Notifier Configuration")

NotifierConfig.java

```
@Configuration(proxyBeanMethods = false)

public class NotifierConfig {



    private final InstanceRepository repository;



    private final ObjectProvider<List<Notifier>> otherNotifiers;



    public NotifierConfig(InstanceRepository repository, ObjectProvider<List<Notifier>> otherNotifiers) {

        this.repository = repository;

        this.otherNotifiers = otherNotifiers;

    }



    @Bean

    public FilteringNotifier filteringNotifier() {

        CompositeNotifier delegate = new CompositeNotifier(

            this.otherNotifiers.getIfAvailable(Collections::emptyList)

        );

        return new FilteringNotifier(delegate, this.repository);

    }



    @Primary

    @Bean(initMethod = "start", destroyMethod = "stop")

    public RemindingNotifier remindingNotifier(FilteringNotifier filteringNotifier) {

        RemindingNotifier notifier = new RemindingNotifier(

            filteringNotifier, this.repository

        );

        notifier.setReminderPeriod(Duration.ofMinutes(10));

        notifier.setCheckReminderInterval(Duration.ofSeconds(10));

        return notifier;

    }

}
```

**Notification Features**:

* Custom event logging
* Filtering notifier for selective notifications
* Reminding notifier (sends reminders every 10 minutes)
* Composable notifier chain

## UI Customizations[​](#ui-customizations "Direct link to UI Customizations")

### External Views[​](#external-views "Direct link to External Views")

`application.yml` of the sample contains several YAML documents, each setting `spring.boot.admin.ui.external-views`. They exist as tagged snippets for the reference documentation (simple link, dropdown, dropdown that is also a link). Spring Boot does not merge lists across property sources: the document that is loaded last wins and replaces the whole list. The effective configuration therefore is:

```
spring:

  boot:

    admin:

      ui:

        external-views:

          - label: Link w children

            url: https://codecentric.de

            children:

              - label: "📖 Docs"

                url: https://codecentric.github.io/spring-boot-admin/current/

              - label: "📦 Maven"

                url: https://search.maven.org/search?q=g:de.codecentric%20AND%20a:spring-boot-admin-starter-server

              - label: "🐙 GitHub"

                url: https://github.com/codecentric/spring-boot-admin

          - label: "🎅 Is it christmas"

            url: https://isitchristmas.com

            iframe: true
```

The other variants (the `🚀` simple link with `order: 2000` and a dropdown without its own `url`) are overridden in the sample. To try them, move them into a separate profile or replace the last document.

### View Settings[​](#view-settings "Direct link to View Settings")

```
spring:

  boot:

    admin:

      ui:

        view-settings:

          - name: "journal"

            enabled: false
```

## Testing the Sample[​](#testing-the-sample "Direct link to Testing the Sample")

### Access the UI[​](#access-the-ui "Direct link to Access the UI")

1. Start the application
2. Navigate to `http://localhost:8080`
3. Login (if `secure` profile is active)
4. View the registered instances

### Test Self-Monitoring[​](#test-self-monitoring "Direct link to Test Self-Monitoring")

The application monitors itself via the Admin Client. You should see:

* Application name: `spring-boot-admin-sample-servlet`
* Status: UP
* All actuator endpoints available
* Custom metadata and tags

### Test Notifications[​](#test-notifications "Direct link to Test Notifications")

Monitor the logs for custom notification events:

```
INFO - Instance spring-boot-admin-sample-servlet (...) is UP

INFO - Instance spring-boot-admin-sample-servlet (...) ENDPOINTS_DETECTED
```

### Test Custom Headers[​](#test-custom-headers "Direct link to Test Custom Headers")

All requests to instances include the custom header `X-CUSTOM: My Custom Value`.

### Test External Views[​](#test-external-views "Direct link to Test External Views")

Click the external view links in the navigation:

* "Link w children" - Clicking the label opens codecentric.de; the dropdown lists Docs, Maven and GitHub links
* "🎅 Is it christmas" - Iframe view

The `🚀` link is not shown, because its document is overridden by the later `external-views` list (see above).

## Build and Deploy[​](#build-and-deploy "Direct link to Build and Deploy")

### Build JAR[​](#build-jar "Direct link to Build JAR")

```
mvn clean package
```

Produces: `target/spring-boot-admin-sample-servlet.jar`

### Run JAR[​](#run-jar "Direct link to Run JAR")

```
java -jar target/spring-boot-admin-sample-servlet.jar
```

### With Profiles[​](#with-profiles "Direct link to With Profiles")

```
java -jar target/spring-boot-admin-sample-servlet.jar \

  --spring.profiles.active=secure
```

### Deployment Considerations[​](#deployment-considerations "Direct link to Deployment Considerations")

When deploying, consider:

1. **External Database**: Replace HSQLDB with PostgreSQL/MySQL
2. **Mail Server**: Configure SMTP for real notifications
3. **Security**: Use external user store (LDAP/OAuth2)
4. **HTTPS**: Enable TLS/SSL

Example deployment configuration:

```
spring:

  datasource:

    url: jdbc:postgresql://localhost:5432/admin

    username: admin

    password: ${DB_PASSWORD}



  mail:

    host: smtp.company.com

    port: 587

    username: ${SMTP_USER}

    password: ${SMTP_PASSWORD}



server:

  port: 8443

  ssl:

    enabled: true

    key-store: classpath:keystore.p12

    key-store-password: ${KEYSTORE_PASSWORD}
```

## Customization Ideas[​](#customization-ideas "Direct link to Customization Ideas")

### Add Custom Actuator Endpoint[​](#add-custom-actuator-endpoint "Direct link to Add Custom Actuator Endpoint")

Create a custom endpoint (example included):

```
@Component

@Endpoint(id = "custom")

public class CustomEndpoint {



    @ReadOperation

    public Map<String, Object> customEndpoint() {

        return Map.of(

            "message", "Hello from custom endpoint",

            "timestamp", Instant.now()

        );

    }

}
```

### Add Database Notifier[​](#add-database-notifier "Direct link to Add Database Notifier")

Replace log-based notifier with database persistence:

```
public class DatabaseNotifier extends AbstractEventNotifier {



    private final EventRepository eventRepository;



    @Override

    protected Mono<Void> doNotify(InstanceEvent event, Instance instance) {

        return Mono.fromRunnable(() -> {

            eventRepository.save(new EventEntity(event, instance));

        });

    }

}
```

### Add Custom Metadata[​](#add-custom-metadata "Direct link to Add Custom Metadata")

Enhance self-registration with custom metadata:

```
spring:

  boot:

    admin:

      client:

        instance:

          metadata:

            version: ${project.version}

            region: us-east-1

            team: platform

            tags:

              environment: production

              cost-center: engineering
```

## Troubleshooting[​](#troubleshooting "Direct link to Troubleshooting")

### Port Already in Use[​](#port-already-in-use "Direct link to Port Already in Use")

```
# Change port (also point the client at the new port)

mvn spring-boot:run -Dspring-boot.run.profiles=insecure \

  -Dspring-boot.run.arguments="--server.port=9090 --spring.boot.admin.client.url=http://localhost:9090"
```

### Security Issues[​](#security-issues "Direct link to Security Issues")

If you cannot access the UI:

1. Check if `secure` profile is active
2. Verify credentials: `user` / `password`
3. Check CSRF token in browser console
4. Clear browser cookies

### Self-Registration Fails[​](#self-registration-fails "Direct link to Self-Registration Fails")

1. Verify client URL matches server URL
2. Check actuator endpoints are exposed
3. Review logs for connection errors
4. Ensure security permits instance registration

### Mail Notifications Not Working[​](#mail-notifications-not-working "Direct link to Mail Notifications Not Working")

1. Configure valid SMTP server
2. Check firewall/network access
3. Verify credentials
4. Enable debug logging:

```
logging:

  level:

    org.springframework.mail: DEBUG
```

## Key Takeaways[​](#key-takeaways "Direct link to Key Takeaways")

This sample demonstrates:

✅ **Complete Deployment Setup**

* Security, notifications

✅ **Self-Monitoring Pattern**

* Admin Server monitoring itself via Admin Client

✅ **Extensibility**

* Custom notifiers, endpoints, headers, UI views

✅ **Best Practices**

* Profile-based configuration
* CSRF protection
* Proper security configuration

## Next Steps[​](#next-steps "Direct link to Next Steps")

* Explore [Reactive Sample](/4.1.4-SNAPSHOT/docs/samples/sample-reactive.md) for WebFlux alternative
* Review [Security Documentation](/4.1.4-SNAPSHOT/docs/05-security/) for deployment hardening
* Check [Customization Guide](/4.1.4-SNAPSHOT/docs/06-customization/) for more extensions
* See [Notification Configuration](/4.1.4-SNAPSHOT/docs/02-server/notifications/) for notifier options

## See Also[​](#see-also "Direct link to See Also")

* [Server Configuration](/4.1.4-SNAPSHOT/docs/server/server.md)
* [Client Registration](/4.1.4-SNAPSHOT/docs/client/registration.md)
* [UI Customization](/4.1.4-SNAPSHOT/docs/06-customization/)
* [Spring Security Integration](/4.1.4-SNAPSHOT/docs/security/server-authentication.md)
