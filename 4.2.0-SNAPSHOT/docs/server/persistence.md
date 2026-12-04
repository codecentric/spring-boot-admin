# Persistence and Event Store

Spring Boot Admin uses an event-sourced architecture to track the state of registered applications. All changes to application instances are stored as events in an `InstanceEventStore`, allowing the server to rebuild application state and maintain a complete audit trail.

## Event Store Architecture[​](#event-store-architecture "Direct link to Event Store Architecture")

The `InstanceEventStore` is responsible for storing all instance-related events. Spring Boot Admin provides two built-in implementations:

### InMemoryEventStore[​](#inmemoryeventstore "Direct link to InMemoryEventStore")

The default implementation stores events in memory using a `ConcurrentHashMap`. This is suitable for single-instance deployments and development environments.

**Characteristics:**

* Fast and lightweight
* Non-persistent (data lost on restart)
* Limited by available memory
* Configurable maximum log size per instance

**Configuration:**

The maximum number of events retained per instance can be configured with `spring.boot.admin.event-store.max-log-size-per-aggregate`. It defaults to `100`.

```
spring:

  boot:

    admin:

      event-store:

        max-log-size-per-aggregate: 100
```

The default configuration creates an `InMemoryEventStore` with a maximum of 100 events per instance aggregate. Older events are automatically removed when the limit is reached.

### HazelcastEventStore[​](#hazelcasteventstore "Direct link to HazelcastEventStore")

For clustered deployments, the `HazelcastEventStore` shares events between the cluster nodes using Hazelcast's `IMap`. The data is held in memory and replicated across the members; it is not written to disk unless you configure Hazelcast persistence yourself.

**Characteristics:**

* Distributed across cluster nodes
* Survives single-node failures
* Automatic synchronization between nodes
* Real-time event publishing across the cluster

**Configuration:**

First, add the Hazelcast dependencies. `spring-boot-starter-hazelcast` is required, because Spring Boot uses it to create the `HazelcastInstance` that Spring Boot Admin detects:

pom.xml

```
<dependency>

    <groupId>org.springframework.boot</groupId>

    <artifactId>spring-boot-starter-hazelcast</artifactId>

</dependency>

<dependency>

    <groupId>com.hazelcast</groupId>

    <artifactId>hazelcast</artifactId>

</dependency>
```

Then provide a Hazelcast `Config` bean. Spring Boot creates the `HazelcastInstance` from it, and Spring Boot Admin auto-configures the `HazelcastEventStore` (including `spring.boot.admin.event-store.*`):

```
import com.hazelcast.config.Config;

import com.hazelcast.config.MapConfig;

import com.hazelcast.config.MergePolicyConfig;

import com.hazelcast.spi.merge.PutIfAbsentMergePolicy;



@Configuration

public class HazelcastConfig {



    @Bean

    public Config hazelcastConfig() {

        MapConfig mapConfig = new MapConfig("spring-boot-admin-event-store")

            .setBackupCount(1)

            .setMergePolicyConfig(new MergePolicyConfig(

                PutIfAbsentMergePolicy.class.getName(), 100));



        Config config = new Config();

        config.addMapConfig(mapConfig);

        return config;

    }

}
```

See [Hazelcast Clustering](/4.2.0-SNAPSHOT/docs/integration/hazelcast.md) for the complete setup. Declaring your own `InstanceEventStore` bean makes the auto-configured Hazelcast event store back off.

**How it works:**

The `HazelcastEventStore` listens to map entry updates and publishes new events to all cluster nodes:

```
eventLog.addEntryListener(new EntryAdapter<InstanceId, List<InstanceEvent>>() {

    @Override

    public void entryUpdated(EntryEvent<InstanceId, List<InstanceEvent>> event) {

        long lastKnownVersion = getLastVersion(event.getOldValue());

        List<InstanceEvent> newEvents = event.getValue()

            .stream()

            .filter((e) -> e.getVersion() > lastKnownVersion)

            .toList();

        publish(newEvents);

    }

}, true);
```

## Event Types[​](#event-types "Direct link to Event Types")

The event store manages different types of instance events:

* `InstanceRegisteredEvent` - Application registers with the server
* `InstanceDeregisteredEvent` - Application unregisters or is removed
* `InstanceStatusChangedEvent` - Health status changes
* `InstanceEndpointsDetectedEvent` - Actuator endpoints discovered
* `InstanceInfoChangedEvent` - Application info updated
* `InstanceRegistrationUpdatedEvent` - Registration details changed

Each event contains:

* Instance ID
* Timestamp
* Version (for optimistic locking)
* Event-specific data

## InstanceEventStore Interface[​](#instanceeventstore-interface "Direct link to InstanceEventStore Interface")

```
public interface InstanceEventStore extends Publisher<InstanceEvent> {



    Flux<InstanceEvent> findAll();



    Flux<InstanceEvent> find(InstanceId id);



    Mono<Void> append(List<InstanceEvent> events);

}
```

### Methods[​](#methods "Direct link to Methods")

* **`findAll()`** - Returns all events for all instances
* **`find(InstanceId id)`** - Returns events for a specific instance
* **`append(List<InstanceEvent> events)`** - Appends new events to the store

The store also implements `Publisher<InstanceEvent>`, allowing components to subscribe to new events in real-time.

## Event Versioning and Optimistic Locking[​](#event-versioning-and-optimistic-locking "Direct link to Event Versioning and Optimistic Locking")

Events are versioned to prevent concurrent modification issues. Each event includes a version number that increments with each change:

```
public abstract class InstanceEvent implements Serializable {

    private final InstanceId instance;

    private final long version;

    private final Instant timestamp;

    private final String type;



    // ...

}
```

When appending events, the event store checks that the version matches the expected sequence, throwing an `OptimisticLockingException` if there's a conflict.

## Event Publishing[​](#event-publishing "Direct link to Event Publishing")

The event store publishes events to subscribers, enabling reactive processing:

```
Flux.from(eventStore).subscribe(event -> {

    if (event instanceof InstanceStatusChangedEvent statusEvent) {

        // React to status changes

        System.out.println("Instance " + event.getInstance() +

                          " changed to " + statusEvent.getStatusInfo().getStatus());

    }

});
```

## Configuring Event Store Size[​](#configuring-event-store-size "Direct link to Configuring Event Store Size")

Control the maximum number of events stored per instance:

```
spring:

  boot:

    admin:

      event-store:

        max-log-size-per-aggregate: 500
```

When the limit is reached, the oldest events are removed. This prevents unbounded memory growth while maintaining recent history. The property applies to the auto-configured in-memory and Hazelcast event stores. Declaring your own `InstanceEventStore` bean disables them, so a custom store must apply its own retention limit.

## Custom Event Store Implementation[​](#custom-event-store-implementation "Direct link to Custom Event Store Implementation")

You can implement your own event store for custom persistence requirements (e.g., database, external cache):

```
public class CustomEventStore implements InstanceEventStore {



    @Override

    public Flux<InstanceEvent> findAll() {

        // Load all events from your storage

    }



    @Override

    public Flux<InstanceEvent> find(InstanceId id) {

        // Load events for specific instance

    }



    @Override

    public Mono<Void> append(List<InstanceEvent> events) {

        // Persist events and publish to subscribers

    }



    @Override

    public void subscribe(Subscriber<? super InstanceEvent> subscriber) {

        // Handle event subscriptions

    }

}
```

Then register your custom implementation as a bean:

```
@Bean

public InstanceEventStore eventStore() {

    return new CustomEventStore();

}
```

## Best Practices[​](#best-practices "Direct link to Best Practices")

1. **For Development**: Use `InMemoryEventStore` for simplicity
2. **For Single Instance Deployments**: Use `InMemoryEventStore` if restart data loss is acceptable
3. **For Clustered Deployments**: Use `HazelcastEventStore` for high availability
4. **For Large Deployments**: Tune the max log size to balance memory usage and history retention
5. **For Custom Requirements**: Implement your own event store with database or distributed cache backing

## Monitoring Event Store[​](#monitoring-event-store "Direct link to Monitoring Event Store")

Monitor event store health through actuator endpoints or by subscribing to events:

```
@Component

public class EventStoreMonitor {



    public EventStoreMonitor(InstanceEventStore eventStore) {

        Flux.from(eventStore).subscribe(event -> {

            // Log or metric collection

            log.debug("Event: {} for instance {}",

                     event.getType(), event.getInstance());

        });

    }

}
```

## See Also[​](#see-also "Direct link to See Also")

* [Clustering](/4.2.0-SNAPSHOT/docs/server/Clustering.md) - Learn about clustering with Hazelcast
* [Events](/4.2.0-SNAPSHOT/docs/server/Events.md) - Understand the event system
* [Instance Registry](/4.2.0-SNAPSHOT/docs/server/instance-registry.md) - How instances are managed
