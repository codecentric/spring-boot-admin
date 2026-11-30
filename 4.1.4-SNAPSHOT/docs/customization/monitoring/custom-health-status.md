# Custom Health Status

Customize how Spring Boot Admin Server retrieves and interprets health status from instances.

## Overview[​](#overview "Direct link to Overview")

The Admin Server monitors instance health by querying the `/actuator/health` endpoint. You can customize:

1. **StatusUpdater** - How health status is retrieved and parsed
2. **InfoUpdater** - How instance info is retrieved
3. **Status interpretation** - Custom status codes and logic

<!-- -->

***

## Default Behavior[​](#default-behavior "Direct link to Default Behavior")

### StatusUpdater[​](#statusupdater "Direct link to StatusUpdater")

By default, `StatusUpdater` queries the health endpoint:

**StatusUpdater.java** (simplified):

```
protected Mono<Instance> doUpdateStatus(Instance instance) {

    return instanceWebClient.instance(instance)

        .get()

        .uri(Endpoint.HEALTH)

        .exchangeToMono(this::convertStatusInfo)

        .timeout(timeout.minusSeconds(1).abs())

        .onErrorResume(this::handleError)

        .map(instance::withStatusInfo);

}



protected StatusInfo getStatusInfoFromStatus(HttpStatusCode httpStatus, Map<String, ?> body) {

    if (httpStatus.is2xxSuccessful()) {

        return StatusInfo.ofUp();

    }

    // Return DOWN with error details

    return StatusInfo.ofDown(details);

}



private Mono<StatusInfo> handleError(Throwable ex) {

    Map<String, Object> details = new HashMap<>();

    details.put("message", ex.getMessage());

    details.put("exception", ex.getClass().getName());

    return Mono.just(StatusInfo.ofOffline(details));

}
```

The timeout is the status interval (`spring.boot.admin.monitor.status-interval`, default `10s`) minus a safety margin of one second. `StatusUpdateTrigger` sets it on the `StatusUpdater` before every check, so a timeout configured on a custom `StatusUpdater` bean is overwritten. The properties `spring.boot.admin.monitor.default-timeout` and `spring.boot.admin.monitor.timeout.<endpointId>` do not change this value; they configure a separate per-request timeout filter for calls to the instances, so the shorter of the two limits applies.

**Status Mapping**:

* HTTP 2xx → `UP`
* HTTP 4xx/5xx → `DOWN`
* Network error → `OFFLINE`

If the response has a JSON (or actuator) content type and a body with a string `status` property, that value is used as is (`StatusInfo.from(body)`), regardless of the HTTP status code. `getStatusInfoFromStatus` is only consulted when the body is empty, the content type is not compatible with JSON, or the body has no string `status` property.

`StatusUpdater` has two constructors: `(InstanceRepository, InstanceWebClient, ApiMediaTypeHandler, HealthGroupsCache)` and `(InstanceRepository, InstanceWebClient, ApiMediaTypeHandler, BiPredicate<StatusInfo, StatusInfo> statusChangeDetection, HealthGroupsCache)`. `InstanceWebClient` and `ApiMediaTypeHandler` are not beans: inject `InstanceWebClient.Builder` and call `build()`, and create the handler with `new`. `HealthGroupsCache` is a bean. The fields of `StatusUpdater` and `InfoUpdater` are private, so subclasses that need the `InstanceWebClient` must keep their own reference.

***

## StatusInfo[​](#statusinfo "Direct link to StatusInfo")

### Built-in Status Codes[​](#built-in-status-codes "Direct link to Built-in Status Codes")

```
public static final String STATUS_UNKNOWN = "UNKNOWN";

public static final String STATUS_OUT_OF_SERVICE = "OUT_OF_SERVICE";

public static final String STATUS_UP = "UP";

public static final String STATUS_DOWN = "DOWN";

public static final String STATUS_OFFLINE = "OFFLINE";

public static final String STATUS_RESTRICTED = "RESTRICTED";
```

**Status Priority** (highest to lowest):

1. `DOWN`
2. `OUT_OF_SERVICE`
3. `OFFLINE`
4. `UNKNOWN`
5. `RESTRICTED`
6. `UP`

### Creating StatusInfo[​](#creating-statusinfo "Direct link to Creating StatusInfo")

```
// UP status

StatusInfo.ofUp();

StatusInfo.ofUp(Map.of("version", "1.0.0"));



// DOWN status

StatusInfo.ofDown();

StatusInfo.ofDown(Map.of("error", "Database unreachable"));



// OFFLINE status

StatusInfo.ofOffline();

StatusInfo.ofOffline(Map.of("message", "Connection timeout"));



// Custom status

StatusInfo.valueOf("DEGRADED", Map.of("reason", "High latency"));
```

***

## Custom StatusUpdater[​](#custom-statusupdater "Direct link to Custom StatusUpdater")

### Status Check Timeout[​](#status-check-timeout "Direct link to Status Check Timeout")

The timeout of the status check cannot be set on the `StatusUpdater` bean: `StatusUpdateTrigger` calls `statusUpdater.timeout(...)` with the `spring.boot.admin.monitor.status-interval` (default `10s`) before every check, which overwrites any value set in your configuration. The status updater's own limit is therefore the status interval minus one second.

The request also passes through a separate per-request timeout filter, which uses `spring.boot.admin.monitor.timeout.<endpointId>` (for example `timeout.health`) or, if that is not set, `spring.boot.admin.monitor.default-timeout` (default `10s`). The shorter of the two limits applies. To allow longer health checks, raise `status-interval` and also `default-timeout` (or `timeout.health`).

### Example: Custom Status Interpretation[​](#example-custom-status-interpretation "Direct link to Example: Custom Status Interpretation")

```
package com.example.admin;



import java.util.Map;



import org.springframework.context.annotation.Bean;

import org.springframework.context.annotation.Configuration;

import org.springframework.http.HttpStatusCode;



import de.codecentric.boot.admin.server.domain.entities.InstanceRepository;

import de.codecentric.boot.admin.server.domain.values.StatusInfo;

import de.codecentric.boot.admin.server.services.ApiMediaTypeHandler;

import de.codecentric.boot.admin.server.services.HealthGroupsCache;

import de.codecentric.boot.admin.server.services.StatusUpdater;

import de.codecentric.boot.admin.server.web.client.InstanceWebClient;



@Configuration

public class StatusUpdaterConfig {



    @Bean

    public StatusUpdater statusUpdater(

            InstanceRepository repository,

            InstanceWebClient.Builder instanceWebClientBuilder,

            HealthGroupsCache healthGroupsCache) {



        return new CustomStatusUpdater(repository, instanceWebClientBuilder.build(),

            new ApiMediaTypeHandler(), healthGroupsCache);

    }



    static class CustomStatusUpdater extends StatusUpdater {



        public CustomStatusUpdater(

                InstanceRepository repository,

                InstanceWebClient instanceWebClient,

                ApiMediaTypeHandler apiMediaTypeHandler,

                HealthGroupsCache healthGroupsCache) {

            super(repository, instanceWebClient, apiMediaTypeHandler, healthGroupsCache);

        }



        @Override

        protected StatusInfo getStatusInfoFromStatus(HttpStatusCode httpStatus, Map<String, ?> body) {

            // Custom logic: 503 Service Unavailable = OUT_OF_SERVICE

            if (httpStatus.value() == 503) {

                return StatusInfo.valueOf("OUT_OF_SERVICE", body);

            }



            // Custom logic: 429 Too Many Requests = RESTRICTED

            if (httpStatus.value() == 429) {

                return StatusInfo.valueOf("RESTRICTED",

                    Map.of("reason", "Rate limited"));

            }



            // Delegate to default behavior

            return super.getStatusInfoFromStatus(httpStatus, body);

        }

    }

}
```

note

`getStatusInfoFromStatus` is only called when the response body has no string `status` property (or no JSON body at all), e.g. a `503` with an empty or non-JSON body. A body like `{"status":"DOWN"}` is converted directly via `StatusInfo.from(body)` and never reaches this method. To remap statuses that are present in the body, post-process the result of `doUpdateStatus` (see [Custom Status Codes](#custom-status-codes)).

### Example: Custom Health Endpoint[​](#example-custom-health-endpoint "Direct link to Example: Custom Health Endpoint")

Query a different health endpoint:

```
package com.example.admin;



import reactor.core.publisher.Mono;



import de.codecentric.boot.admin.server.domain.entities.Instance;

import de.codecentric.boot.admin.server.domain.entities.InstanceRepository;

import de.codecentric.boot.admin.server.services.ApiMediaTypeHandler;

import de.codecentric.boot.admin.server.services.HealthGroupsCache;

import de.codecentric.boot.admin.server.services.StatusUpdater;

import de.codecentric.boot.admin.server.web.client.InstanceWebClient;



public class CustomHealthEndpointStatusUpdater extends StatusUpdater {



    private final InstanceWebClient instanceWebClient;



    public CustomHealthEndpointStatusUpdater(

            InstanceRepository repository,

            InstanceWebClient instanceWebClient,

            ApiMediaTypeHandler apiMediaTypeHandler,

            HealthGroupsCache healthGroupsCache) {

        super(repository, instanceWebClient, apiMediaTypeHandler, healthGroupsCache);

        this.instanceWebClient = instanceWebClient;

    }



    @Override

    protected Mono<Instance> doUpdateStatus(Instance instance) {

        if (!instance.isRegistered()) {

            return Mono.empty();

        }



        // Endpoint id (e.g. "health") or absolute URL, taken from metadata

        String customHealthEndpoint = instance.getRegistration()

            .getMetadata()

            .getOrDefault("health-endpoint", "health");



        return this.instanceWebClient.instance(instance)

            .get()

            .uri(customHealthEndpoint)

            .exchangeToMono(this::convertStatusInfo)

            .onErrorResume(this::handleError)

            .map(instance::withStatusInfo);

    }

}
```

**Client Configuration**:

```
spring:

  boot:

    admin:

      client:

        instance:

          metadata:

            health-endpoint: custom-health
```

The value must be the id of an endpoint listed in the instance's actuator index (here `custom-health`) or an absolute URL. A relative path such as `/custom/health` is not supported: its first segment is resolved as endpoint id.

### Example: Combine Multiple Health Checks[​](#example-combine-multiple-health-checks "Direct link to Example: Combine Multiple Health Checks")

```
package com.example.admin;



import java.util.Map;



import reactor.core.publisher.Mono;



import de.codecentric.boot.admin.server.domain.entities.Instance;

import de.codecentric.boot.admin.server.domain.entities.InstanceRepository;

import de.codecentric.boot.admin.server.domain.values.StatusInfo;

import de.codecentric.boot.admin.server.services.ApiMediaTypeHandler;

import de.codecentric.boot.admin.server.services.HealthGroupsCache;

import de.codecentric.boot.admin.server.services.StatusUpdater;

import de.codecentric.boot.admin.server.web.client.InstanceWebClient;



public class AggregatedStatusUpdater extends StatusUpdater {



    private final InstanceWebClient instanceWebClient;



    public AggregatedStatusUpdater(

            InstanceRepository repository,

            InstanceWebClient instanceWebClient,

            ApiMediaTypeHandler apiMediaTypeHandler,

            HealthGroupsCache healthGroupsCache) {

        super(repository, instanceWebClient, apiMediaTypeHandler, healthGroupsCache);

        this.instanceWebClient = instanceWebClient;

    }



    @Override

    protected Mono<Instance> doUpdateStatus(Instance instance) {

        if (!instance.isRegistered()) {

            return Mono.empty();

        }



        // Check both health and readiness

        Mono<StatusInfo> health = instanceWebClient.instance(instance)

            .get()

            .uri("health")

            .exchangeToMono(this::convertStatusInfo)

            .onErrorResume(ex -> Mono.just(StatusInfo.ofOffline()));



        Mono<StatusInfo> readiness = instanceWebClient.instance(instance)

            .get()

            .uri("health/readiness")

            .exchangeToMono(this::convertStatusInfo)

            .onErrorResume(ex -> Mono.just(StatusInfo.ofUp()));



        return Mono.zip(health, readiness, this::combineStatus)

            .map(instance::withStatusInfo);

    }



    private StatusInfo combineStatus(StatusInfo health, StatusInfo readiness) {

        // If either is DOWN, overall is DOWN

        if (health.isDown() || readiness.isDown()) {

            return StatusInfo.ofDown(Map.of(

                "health", health.getStatus(),

                "readiness", readiness.getStatus()

            ));

        }



        // If either is OFFLINE, overall is OFFLINE

        if (health.isOffline() || readiness.isOffline()) {

            return StatusInfo.ofOffline(Map.of(

                "health", health.getStatus(),

                "readiness", readiness.getStatus()

            ));

        }



        // Otherwise UP

        return StatusInfo.ofUp(Map.of(

            "health", health.getStatus(),

            "readiness", readiness.getStatus()

        ));

    }

}
```

***

## Custom InfoUpdater[​](#custom-infoupdater "Direct link to Custom InfoUpdater")

### Default Behavior[​](#default-behavior-1 "Direct link to Default Behavior")

`InfoUpdater` queries `/actuator/info`:

```
protected Mono<Instance> doUpdateInfo(Instance instance) {

    if (instance.getStatusInfo().isOffline() || instance.getStatusInfo().isUnknown()) {

        return Mono.empty();  // Skip if offline

    }



    if (!instance.getEndpoints().isPresent(Endpoint.INFO)) {

        return Mono.empty();  // Skip if no info endpoint

    }



    return instanceWebClient.instance(instance)

        .get()

        .uri(Endpoint.INFO)

        .exchangeToMono(response -> convertInfo(instance, response))

        .onErrorResume(ex -> Mono.just(convertInfo(instance, ex)))

        .map(instance::withInfo);

}
```

### Example: Custom Info Endpoint[​](#example-custom-info-endpoint "Direct link to Example: Custom Info Endpoint")

```
package com.example.admin;



import reactor.core.publisher.Mono;



import de.codecentric.boot.admin.server.domain.entities.Instance;

import de.codecentric.boot.admin.server.domain.entities.InstanceRepository;

import de.codecentric.boot.admin.server.domain.values.Info;

import de.codecentric.boot.admin.server.services.ApiMediaTypeHandler;

import de.codecentric.boot.admin.server.services.InfoUpdater;

import de.codecentric.boot.admin.server.web.client.InstanceWebClient;



public class CustomInfoUpdater extends InfoUpdater {



    private final InstanceWebClient instanceWebClient;



    public CustomInfoUpdater(

            InstanceRepository repository,

            InstanceWebClient instanceWebClient,

            ApiMediaTypeHandler apiMediaTypeHandler) {

        super(repository, instanceWebClient, apiMediaTypeHandler);

        this.instanceWebClient = instanceWebClient;

    }



    @Override

    protected Mono<Instance> doUpdateInfo(Instance instance) {

        if (instance.getStatusInfo().isOffline() || instance.getStatusInfo().isUnknown()) {

            return Mono.empty();

        }



        // Endpoint id (e.g. "info") or absolute URL, taken from metadata

        String infoEndpoint = instance.getRegistration()

            .getMetadata()

            .getOrDefault("info-endpoint", "info");



        return instanceWebClient.instance(instance)

            .get()

            .uri(infoEndpoint)

            .exchangeToMono(response -> convertInfo(instance, response))

            .onErrorResume(ex -> Mono.just(Info.empty()))

            .map(instance::withInfo);

    }

}
```

### Example: Enrich Info with Metadata[​](#example-enrich-info-with-metadata "Direct link to Example: Enrich Info with Metadata")

```
package com.example.admin;



import java.util.HashMap;

import java.util.Map;



import reactor.core.publisher.Mono;

import org.springframework.web.reactive.function.client.ClientResponse;



import de.codecentric.boot.admin.server.domain.entities.Instance;

import de.codecentric.boot.admin.server.domain.entities.InstanceRepository;

import de.codecentric.boot.admin.server.domain.values.Info;

import de.codecentric.boot.admin.server.services.ApiMediaTypeHandler;

import de.codecentric.boot.admin.server.services.InfoUpdater;

import de.codecentric.boot.admin.server.web.client.InstanceWebClient;



public class EnrichedInfoUpdater extends InfoUpdater {



    public EnrichedInfoUpdater(

            InstanceRepository repository,

            InstanceWebClient instanceWebClient,

            ApiMediaTypeHandler apiMediaTypeHandler) {

        super(repository, instanceWebClient, apiMediaTypeHandler);

    }



    @Override

    protected Mono<Info> convertInfo(Instance instance, ClientResponse response) {

        return super.convertInfo(instance, response)

            .map(info -> enrichInfo(instance, info));

    }



    private Info enrichInfo(Instance instance, Info originalInfo) {

        Map<String, Object> enriched = new HashMap<>(originalInfo.getValues());



        // Add metadata to info

        enriched.put("metadata", instance.getRegistration().getMetadata());



        // Add custom fields

        enriched.put("statusTimestamp",

            instance.getStatusTimestamp().toString());



        enriched.put("instanceId", instance.getId().getValue());



        return Info.from(enriched);

    }

}
```

***

## Custom Status Codes[​](#custom-status-codes "Direct link to Custom Status Codes")

Define custom status codes for specific scenarios. Since a body with a string `status` property is converted directly (`getStatusInfoFromStatus` is not called for it), remap the result of `doUpdateStatus`:

```
package com.example.admin;



import reactor.core.publisher.Mono;

import org.springframework.context.annotation.Bean;

import org.springframework.context.annotation.Configuration;



import de.codecentric.boot.admin.server.domain.entities.Instance;

import de.codecentric.boot.admin.server.domain.entities.InstanceRepository;

import de.codecentric.boot.admin.server.domain.values.StatusInfo;

import de.codecentric.boot.admin.server.services.ApiMediaTypeHandler;

import de.codecentric.boot.admin.server.services.HealthGroupsCache;

import de.codecentric.boot.admin.server.services.StatusUpdater;

import de.codecentric.boot.admin.server.web.client.InstanceWebClient;



@Configuration

public class CustomStatusConfig {



    @Bean

    public StatusUpdater statusUpdater(

            InstanceRepository repository,

            InstanceWebClient.Builder instanceWebClientBuilder,

            HealthGroupsCache healthGroupsCache) {



        return new CustomStatusCodeUpdater(repository, instanceWebClientBuilder.build(),

            new ApiMediaTypeHandler(), healthGroupsCache);

    }



    static class CustomStatusCodeUpdater extends StatusUpdater {



        public CustomStatusCodeUpdater(

                InstanceRepository repository,

                InstanceWebClient instanceWebClient,

                ApiMediaTypeHandler apiMediaTypeHandler,

                HealthGroupsCache healthGroupsCache) {

            super(repository, instanceWebClient, apiMediaTypeHandler, healthGroupsCache);

        }



        @Override

        protected Mono<Instance> doUpdateStatus(Instance instance) {

            return super.doUpdateStatus(instance).map(this::remap);

        }



        private Instance remap(Instance updated) {

            StatusInfo info = updated.getStatusInfo();

            return switch (info.getStatus()) {

                case "MAINTENANCE" -> updated.withStatusInfo(

                    StatusInfo.valueOf("OUT_OF_SERVICE", info.getDetails()));

                case "WARMING_UP" -> updated.withStatusInfo(

                    StatusInfo.valueOf("RESTRICTED", info.getDetails()));

                default -> updated;

            };

        }

    }

}
```

The original status is applied first and the remapped one afterwards, so both changes are recorded as status events. Once the instance already has the mapped status, every poll whose body still reports `MAINTENANCE` therefore emits two `InstanceStatusChangedEvent`s (`OUT_OF_SERVICE` -> `MAINTENANCE` -> `OUT_OF_SERVICE`) with the default `STATUS_ONLY` change detection strategy. Keep this in mind when notifiers listen to status changes, or filter such events in the notifier. Without remapping, Spring Boot Admin also accepts arbitrary status strings from the health body (e.g. `WARMING_UP`) and displays them as they are.

warning

A custom status only reaches the top-level `status` of `/actuator/health` if the client knows its position in the status order. Spring Boot's `SimpleStatusAggregator` ignores every status that is not listed in `management.endpoint.health.status.order` (default: `DOWN, OUT_OF_SERVICE, UP, UNKNOWN`). If other health contributors report `UP`, the aggregate stays `UP` and the `WARMING_UP` branch above never fires. Register the status on the client:

application.yml (client)

```
management:

  endpoint:

    health:

      status:

        order: DOWN,OUT_OF_SERVICE,WARMING_UP,UP,UNKNOWN
```

The same applies to any other custom status, such as `STARTING` in the example further below.

**Client Health Indicator**:

```
package com.example.client;



import org.springframework.boot.health.contributor.Health;

import org.springframework.boot.health.contributor.HealthIndicator;

import org.springframework.stereotype.Component;



@Component

public class CustomHealthIndicator implements HealthIndicator {



    private boolean warming = true;



    @Override

    public Health health() {

        if (warming) {

            return Health.status("WARMING_UP")

                .withDetail("progress", "50%")

                .build();

        }



        return Health.up().build();

    }

}
```

***

## Advanced Scenarios[​](#advanced-scenarios "Direct link to Advanced Scenarios")

### Scenario 1: External Health Check[​](#scenario-1-external-health-check "Direct link to Scenario 1: External Health Check")

Query an external monitoring service:

```
package com.example.admin;



import java.util.Map;



import org.springframework.web.reactive.function.client.WebClient;

import reactor.core.publisher.Mono;



import de.codecentric.boot.admin.server.domain.entities.Instance;

import de.codecentric.boot.admin.server.domain.entities.InstanceRepository;

import de.codecentric.boot.admin.server.domain.values.StatusInfo;

import de.codecentric.boot.admin.server.services.ApiMediaTypeHandler;

import de.codecentric.boot.admin.server.services.HealthGroupsCache;

import de.codecentric.boot.admin.server.services.StatusUpdater;

import de.codecentric.boot.admin.server.web.client.InstanceWebClient;



public class ExternalHealthCheckStatusUpdater extends StatusUpdater {



    private final WebClient externalMonitor;



    public ExternalHealthCheckStatusUpdater(

            InstanceRepository repository,

            InstanceWebClient instanceWebClient,

            ApiMediaTypeHandler apiMediaTypeHandler,

            HealthGroupsCache healthGroupsCache,

            WebClient.Builder webClientBuilder) {

        super(repository, instanceWebClient, apiMediaTypeHandler, healthGroupsCache);

        this.externalMonitor = webClientBuilder

            .baseUrl("https://monitoring-service.company.com")

            .build();

    }



    @Override

    protected Mono<Instance> doUpdateStatus(Instance instance) {

        String serviceName = instance.getRegistration().getName();



        // Query external monitoring service

        Mono<StatusInfo> externalStatus = externalMonitor.get()

            .uri("/health/{service}", serviceName)

            .retrieve()

            .bodyToMono(ExternalHealthResponse.class)

            .map(this::convertExternalHealth)

            .onErrorResume(ex -> super.doUpdateStatus(instance)

                .map(Instance::getStatusInfo));



        return externalStatus.map(instance::withStatusInfo);

    }



    private StatusInfo convertExternalHealth(ExternalHealthResponse response) {

        return StatusInfo.valueOf(response.getStatus(), response.getDetails());

    }



    record ExternalHealthResponse(String status, Map<String, Object> details) {

        public String getStatus() { return status; }

        public Map<String, Object> getDetails() { return details; }

    }

}
```

### Scenario 2: Synthetic Monitoring[​](#scenario-2-synthetic-monitoring "Direct link to Scenario 2: Synthetic Monitoring")

Perform synthetic transactions:

```
package com.example.admin;



import java.util.Map;



import reactor.core.publisher.Mono;



import de.codecentric.boot.admin.server.domain.entities.Instance;

import de.codecentric.boot.admin.server.domain.entities.InstanceRepository;

import de.codecentric.boot.admin.server.domain.values.StatusInfo;

import de.codecentric.boot.admin.server.services.ApiMediaTypeHandler;

import de.codecentric.boot.admin.server.services.HealthGroupsCache;

import de.codecentric.boot.admin.server.services.StatusUpdater;

import de.codecentric.boot.admin.server.web.client.InstanceWebClient;



public class SyntheticMonitoringStatusUpdater extends StatusUpdater {



    private final InstanceWebClient instanceWebClient;



    public SyntheticMonitoringStatusUpdater(

            InstanceRepository repository,

            InstanceWebClient instanceWebClient,

            ApiMediaTypeHandler apiMediaTypeHandler,

            HealthGroupsCache healthGroupsCache) {

        super(repository, instanceWebClient, apiMediaTypeHandler, healthGroupsCache);

        this.instanceWebClient = instanceWebClient;

    }



    @Override

    protected Mono<Instance> doUpdateStatus(Instance instance) {

        // 1. Check health endpoint

        Mono<StatusInfo> healthCheck = super.doUpdateStatus(instance)

            .map(Instance::getStatusInfo);



        // 2. Perform synthetic transaction

        Mono<Boolean> syntheticCheck = performSyntheticTransaction(instance);



        return Mono.zip(healthCheck, syntheticCheck,

            (health, synthetic) -> {

                if (health.isDown()) {

                    return health;  // Already down

                }



                if (!synthetic) {

                    return StatusInfo.valueOf("DEGRADED",

                        Map.of("reason", "Synthetic transaction failed"));

                }



                return health;

            })

            .map(instance::withStatusInfo);

    }



    private Mono<Boolean> performSyntheticTransaction(Instance instance) {

        // Example: Try to fetch a known endpoint

        return instanceWebClient.instance(instance)

            .get()

            .uri(instance.getRegistration().getServiceUrl() + "/api/health-check")

            .retrieve()

            .toBodilessEntity()

            .map(response -> response.getStatusCode().is2xxSuccessful())

            .onErrorReturn(false);

    }

}
```

### Scenario 3: Database-Backed Status[​](#scenario-3-database-backed-status "Direct link to Scenario 3: Database-Backed Status")

Store and retrieve status from database:

```
package com.example.admin;



import java.util.Map;



import reactor.core.publisher.Mono;



import de.codecentric.boot.admin.server.domain.entities.Instance;

import de.codecentric.boot.admin.server.domain.entities.InstanceRepository;

import de.codecentric.boot.admin.server.domain.values.StatusInfo;

import de.codecentric.boot.admin.server.services.ApiMediaTypeHandler;

import de.codecentric.boot.admin.server.services.HealthGroupsCache;

import de.codecentric.boot.admin.server.services.StatusUpdater;

import de.codecentric.boot.admin.server.web.client.InstanceWebClient;



public class DatabaseBackedStatusUpdater extends StatusUpdater {



    private final HealthStatusRepository healthStatusRepository;



    public DatabaseBackedStatusUpdater(

            InstanceRepository repository,

            InstanceWebClient instanceWebClient,

            ApiMediaTypeHandler apiMediaTypeHandler,

            HealthGroupsCache healthGroupsCache,

            HealthStatusRepository healthStatusRepository) {

        super(repository, instanceWebClient, apiMediaTypeHandler, healthGroupsCache);

        this.healthStatusRepository = healthStatusRepository;

    }



    @Override

    protected Mono<Instance> doUpdateStatus(Instance instance) {

        return super.doUpdateStatus(instance)

            .flatMap(updatedInstance -> {

                // Save status to database

                HealthStatus status = new HealthStatus(

                    instance.getId().getValue(),

                    updatedInstance.getStatusInfo().getStatus(),

                    updatedInstance.getStatusInfo().getDetails()

                );



                return healthStatusRepository.save(status)

                    .thenReturn(updatedInstance);

            });

    }

}



interface HealthStatusRepository {

    Mono<HealthStatus> save(HealthStatus status);

}



record HealthStatus(String instanceId, String status, Map<String, Object> details) {}
```

***

## Debugging[​](#debugging "Direct link to Debugging")

### Enable Debug Logging[​](#enable-debug-logging "Direct link to Enable Debug Logging")

```
logging:

  level:

    de.codecentric.boot.admin.server.services.StatusUpdater: DEBUG

    de.codecentric.boot.admin.server.services.InfoUpdater: DEBUG
```

**Log Output**:

```
DEBUG StatusUpdater - Update status for Instance{id=abc123, name=my-service}

DEBUG StatusUpdater - Status updated: UP
```

### Monitor Status Updates[​](#monitor-status-updates "Direct link to Monitor Status Updates")

Instance events are not Spring `ApplicationEvent`s, so subscribe to the `InstanceEventStore` and filter for `InstanceStatusChangedEvent`:

```
package com.example.admin;



import jakarta.annotation.PostConstruct;

import jakarta.annotation.PreDestroy;

import org.slf4j.Logger;

import org.slf4j.LoggerFactory;

import org.springframework.stereotype.Component;

import reactor.core.Disposable;

import reactor.core.publisher.Flux;



import de.codecentric.boot.admin.server.domain.events.InstanceStatusChangedEvent;

import de.codecentric.boot.admin.server.eventstore.InstanceEventStore;



@Component

public class StatusChangeLogger {



    private static final Logger log = LoggerFactory.getLogger(StatusChangeLogger.class);



    private final InstanceEventStore eventStore;



    private Disposable subscription;



    public StatusChangeLogger(InstanceEventStore eventStore) {

        this.eventStore = eventStore;

    }



    @PostConstruct

    void subscribe() {

        this.subscription = Flux.from(this.eventStore)

            .ofType(InstanceStatusChangedEvent.class)

            .subscribe((event) -> log.info("Status of instance {} changed to {}",

                event.getInstance(),

                event.getStatusInfo().getStatus()));

    }



    @PreDestroy

    void unsubscribe() {

        if (this.subscription != null) {

            this.subscription.dispose();

        }

    }

}
```

***

## Complete Example[​](#complete-example "Direct link to Complete Example")

```
package com.example.admin;



import java.util.Map;



import reactor.core.publisher.Mono;

import org.springframework.context.annotation.Bean;

import org.springframework.context.annotation.Configuration;

import org.springframework.http.HttpStatusCode;



import de.codecentric.boot.admin.server.domain.entities.Instance;

import de.codecentric.boot.admin.server.domain.entities.InstanceRepository;

import de.codecentric.boot.admin.server.domain.values.StatusInfo;

import de.codecentric.boot.admin.server.services.ApiMediaTypeHandler;

import de.codecentric.boot.admin.server.services.HealthGroupsCache;

import de.codecentric.boot.admin.server.services.StatusUpdater;

import de.codecentric.boot.admin.server.web.client.InstanceWebClient;



@Configuration

public class CustomMonitoringConfig {



    @Bean

    public StatusUpdater statusUpdater(

            InstanceRepository repository,

            InstanceWebClient.Builder instanceWebClientBuilder,

            HealthGroupsCache healthGroupsCache) {



        return new EnhancedStatusUpdater(repository, instanceWebClientBuilder.build(),

                new ApiMediaTypeHandler(), healthGroupsCache);

    }



    static class EnhancedStatusUpdater extends StatusUpdater {



        public EnhancedStatusUpdater(

                InstanceRepository repository,

                InstanceWebClient instanceWebClient,

                ApiMediaTypeHandler apiMediaTypeHandler,

                HealthGroupsCache healthGroupsCache) {

            super(repository, instanceWebClient, apiMediaTypeHandler, healthGroupsCache);

        }



        @Override

        protected Mono<Instance> doUpdateStatus(Instance instance) {

            return super.doUpdateStatus(instance).map(this::remap);

        }



        private Instance remap(Instance updated) {

            StatusInfo info = updated.getStatusInfo();

            return switch (info.getStatus()) {

                case "MAINTENANCE" -> updated.withStatusInfo(

                    StatusInfo.valueOf("OUT_OF_SERVICE", info.getDetails()));

                case "STARTING" -> updated.withStatusInfo(

                    StatusInfo.valueOf("RESTRICTED", Map.of("reason", "Service starting")));

                default -> updated;

            };

        }



        @Override

        protected StatusInfo getStatusInfoFromStatus(HttpStatusCode httpStatus, Map<String, ?> body) {

            if (httpStatus.value() == 503) {

                return StatusInfo.valueOf("OUT_OF_SERVICE", body);

            }

            if (httpStatus.value() == 429) {

                return StatusInfo.valueOf("RESTRICTED", Map.of("reason", "Rate limited"));

            }

            return super.getStatusInfoFromStatus(httpStatus, body);

        }

    }

}
```

note

As in [Custom Status Codes](#custom-status-codes), the remapping emits two status events per poll while the body keeps reporting `MAINTENANCE` or `STARTING`.

For `STARTING` to appear as the top-level status, the client must also list it in `management.endpoint.health.status.order` (e.g. `DOWN,OUT_OF_SERVICE,STARTING,UP,UNKNOWN`), see the [warning above](#custom-status-codes).

***

## See Also[​](#see-also "Direct link to See Also")

* [Server Configuration](/4.1.4-SNAPSHOT/docs/server/server.md)
* [Instance Filters](/4.1.4-SNAPSHOT/docs/customization/monitoring/instance-filters.md)
* [Spring Boot Actuator Health](https://docs.spring.io/spring-boot/reference/actuator/endpoints.html#actuator.endpoints.health)
