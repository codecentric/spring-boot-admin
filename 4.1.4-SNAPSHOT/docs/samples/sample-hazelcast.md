# Hazelcast Sample

Clustered Spring Boot Admin Server deployment using Hazelcast for distributed event storage. This sample demonstrates high-availability setup where multiple Admin Server instances share state via Hazelcast.

## Overview[​](#overview "Direct link to Overview")

**Location**: `spring-boot-admin-samples/spring-boot-admin-sample-hazelcast/`

**Features**:

* Distributed event store with Hazelcast
* Multi-instance clustering
* Shared notification state
* High availability
* TCP/IP cluster discovery
* JMX monitoring enabled

## Prerequisites[​](#prerequisites "Direct link to Prerequisites")

* Java 17+, Maven 3.9+
* Build the project once from the repository root: `mvn clean install -DskipTests` (see [Build All Samples](/4.1.4-SNAPSHOT/docs/samples/.md#build-all-samples))

## Running Multiple Instances[​](#running-multiple-instances "Direct link to Running Multiple Instances")

### Terminal 1 (Port 8080)[​](#terminal-1-port-8080 "Direct link to Terminal 1 (Port 8080)")

```
cd spring-boot-admin-samples/spring-boot-admin-sample-hazelcast

mvn spring-boot:run
```

### Terminal 2 (Port 8081)[​](#terminal-2-port-8081 "Direct link to Terminal 2 (Port 8081)")

```
SERVER_PORT=8081 mvn spring-boot:run
```

### Terminal 3 (Port 8082)[​](#terminal-3-port-8082 "Direct link to Terminal 3 (Port 8082)")

```
SERVER_PORT=8082 mvn spring-boot:run
```

All instances automatically form a cluster and share:

* Instance events
* The registered applications (the instance state is rebuilt from the shared events)
* Notification state (sent notifications)

The notification filters map is only made available as the bean `notificationFiltersMap`; filters are shared across the cluster only if you pass it to your own `FilteringNotifier`, see [Sharing notification filters](/4.1.4-SNAPSHOT/docs/server/Clustering.md#sharing-notification-filters).

Each instance polls all registered applications itself, see [Clustering](/4.1.4-SNAPSHOT/docs/server/Clustering.md).

## Dependencies[​](#dependencies "Direct link to Dependencies")

```
<dependency>

    <groupId>de.codecentric</groupId>

    <artifactId>spring-boot-admin-starter-server</artifactId>

</dependency>

<dependency>

    <groupId>de.codecentric</groupId>

    <artifactId>spring-boot-admin-starter-client</artifactId>

</dependency>

<dependency>

    <groupId>org.springframework.boot</groupId>

    <artifactId>spring-boot-starter-hazelcast</artifactId>

</dependency>

<dependency>

    <groupId>com.hazelcast</groupId>

    <artifactId>hazelcast</artifactId>

</dependency>
```

## Hazelcast Configuration[​](#hazelcast-configuration "Direct link to Hazelcast Configuration")

```
@Bean

public Config hazelcastConfig() {

    // This map is used to store the events.

    // It should be configured to reliably hold all the data,

    // Spring Boot Admin will compact the events, if there are too many

    MapConfig eventStoreMap = new MapConfig(DEFAULT_NAME_EVENT_STORE_MAP).setInMemoryFormat(InMemoryFormat.OBJECT)

        .setBackupCount(1)

        .setMergePolicyConfig(new MergePolicyConfig(PutIfAbsentMergePolicy.class.getName(), 100));



    // This map is used to deduplicate the notifications.

    // If data in this map gets lost it should not be a big issue as it will utmost

    // lead to the same notification to be sent by multiple instances

    MapConfig sentNotificationsMap = new MapConfig(DEFAULT_NAME_SENT_NOTIFICATIONS_MAP)

        .setInMemoryFormat(InMemoryFormat.OBJECT)

        .setBackupCount(1)

        .setEvictionConfig(

                new EvictionConfig().setEvictionPolicy(EvictionPolicy.LRU).setMaxSizePolicy(MaxSizePolicy.PER_NODE))

        .setMergePolicyConfig(new MergePolicyConfig(PutIfAbsentMergePolicy.class.getName(), 100));



    // This map is available as bean "notificationFiltersMap". Filters are only shared across the cluster

    // if you pass it to your own FilteringNotifier.

    MapConfig notificationFiltersMap = new MapConfig(DEFAULT_NAME_NOTIFICATION_FILTERS_MAP)

        .setInMemoryFormat(InMemoryFormat.OBJECT)

        .setBackupCount(1)

        .setMergePolicyConfig(new MergePolicyConfig(PutIfAbsentMergePolicy.class.getName(), 100));



    Config config = new Config();

    config.addMapConfig(eventStoreMap);

    config.addMapConfig(sentNotificationsMap);

    config.addMapConfig(notificationFiltersMap);

    config.setProperty("hazelcast.jmx", "true");



    // WARNING: This setups a local cluster, you change it to fit your needs.

    config.getNetworkConfig().getJoin().getMulticastConfig().setEnabled(false);

    TcpIpConfig tcpIpConfig = config.getNetworkConfig().getJoin().getTcpIpConfig();

    tcpIpConfig.setEnabled(true);

    tcpIpConfig.setMembers(singletonList("127.0.0.1"));

    return config;

}
```

**Configuration Details**:

* **Event Store**: Reliable storage with 1 backup
* **Sent Notifications**: LRU eviction to prevent memory growth
* **Notification Filters**: Map available as `notificationFiltersMap`; wire it into your `FilteringNotifier` to share filters (see [Clustering](/4.1.4-SNAPSHOT/docs/server/Clustering.md#sharing-notification-filters))
* **Cluster**: TCP/IP discovery on localhost
* **JMX**: Enabled for monitoring

## How Clustering Works[​](#how-clustering-works "Direct link to How Clustering Works")

### Event Synchronization[​](#event-synchronization "Direct link to Event Synchronization")

1. Instance A receives status change event
2. Event stored in Hazelcast distributed map
3. Instances B and C receive the event as well
4. All instances update their local state

### Notification Deduplication[​](#notification-deduplication "Direct link to Notification Deduplication")

1. Instance A sends notification
2. Records in Hazelcast sent-notifications map
3. Instance B sees event, checks sent-notifications
4. B skips sending (already sent by A)
5. No duplicate notifications to users

### Load Balancing[​](#load-balancing "Direct link to Load Balancing")

<!-- -->

Users can connect to any instance - they all show the same data.

## Testing Clustering[​](#testing-clustering "Direct link to Testing Clustering")

### Verify Cluster Formation[​](#verify-cluster-formation "Direct link to Verify Cluster Formation")

Check logs for:

```
Members {size:3, ver:3} [

    Member [127.0.0.1]:5701 - e1f2g3h4

    Member [127.0.0.1]:5702 - a5b6c7d8

    Member [127.0.0.1]:5703 - i9j0k1l2

]
```

### Test Event Sharing[​](#test-event-sharing "Direct link to Test Event Sharing")

1. Register an application on instance 8080
2. Check instance 8081 - the application appears there as well
3. Stop instance 8080
4. The application and its events are still visible on 8081 and 8082

### Test High Availability[​](#test-high-availability "Direct link to Test High Availability")

1. Start 3 instances
2. Stop instance 8080
3. Instances 8081 and 8082 continue operating
4. Events are preserved (1 backup)

## Production Configuration[​](#production-configuration "Direct link to Production Configuration")

Hazelcast allows only one discovery method at a time. The sample enables TCP/IP, so disable it (and any other method) when you switch to another one; otherwise Hazelcast fails with an `InvalidConfigurationException`.

### Multicast Discovery[​](#multicast-discovery "Direct link to Multicast Discovery")

```
config.getNetworkConfig().getJoin().getTcpIpConfig().setEnabled(false);

config.getNetworkConfig()

    .getJoin()

    .getMulticastConfig()

    .setEnabled(true)

    .setMulticastGroup("224.2.2.3")

    .setMulticastPort(54327);
```

### TCP/IP with Multiple Hosts[​](#tcpip-with-multiple-hosts "Direct link to TCP/IP with Multiple Hosts")

```
config.getNetworkConfig().getJoin().getMulticastConfig().setEnabled(false);

TcpIpConfig tcpIpConfig = config.getNetworkConfig().getJoin().getTcpIpConfig();

tcpIpConfig.setEnabled(true);

tcpIpConfig.setMembers(Arrays.asList(

    "admin-1.company.com",

    "admin-2.company.com",

    "admin-3.company.com"

));
```

### Kubernetes Discovery[​](#kubernetes-discovery "Direct link to Kubernetes Discovery")

```
config.getNetworkConfig().getJoin().getTcpIpConfig().setEnabled(false);

config.getNetworkConfig().getJoin().getMulticastConfig().setEnabled(false);

config.getNetworkConfig()

    .getJoin()

    .getKubernetesConfig()

    .setEnabled(true)

    .setProperty("namespace", "default")

    .setProperty("service-name", "spring-boot-admin");
```

## Monitoring Hazelcast[​](#monitoring-hazelcast "Direct link to Monitoring Hazelcast")

### JMX[​](#jmx "Direct link to JMX")

Enable JMX and connect with JConsole:

```
jconsole
```

Look for `com.hazelcast` MBeans.

### Hazelcast Management Center[​](#hazelcast-management-center "Direct link to Hazelcast Management Center")

```
docker run -p 8083:8080 hazelcast/management-center
```

Connect to: `http://localhost:8083`

## Key Takeaways[​](#key-takeaways "Direct link to Key Takeaways")

✅ **High Availability**: No single point of failure<br /><!-- -->✅ **Horizontal Scaling**: Add instances dynamically<br /><!-- -->✅ **Shared State**: All instances synchronized<br /><!-- -->✅ **Enterprise Features**: Backup, eviction, merge policies

## Next Steps[​](#next-steps "Direct link to Next Steps")

* [Hazelcast Integration Guide](/4.1.4-SNAPSHOT/docs/integration/hazelcast.md)
* [Servlet Sample](/4.1.4-SNAPSHOT/docs/samples/sample-servlet.md)
* [Custom UI Sample](/4.1.4-SNAPSHOT/docs/samples/sample-custom-ui.md)

## See Also[​](#see-also "Direct link to See Also")

* [Hazelcast Documentation](https://docs.hazelcast.com/)
* [Clustering](/4.1.4-SNAPSHOT/docs/server/Clustering.md)
* [Server Configuration](/4.1.4-SNAPSHOT/docs/server/server.md)
