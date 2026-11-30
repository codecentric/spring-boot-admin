# Notifications

<!-- -->

You can add your own Notifiers by adding Spring Beans which implement the `Notifier` interface, at best by extending`AbstractEventNotifier` or `AbstractStatusChangeNotifier`.

CustomNotifier.java

```
public class CustomNotifier extends AbstractEventNotifier {



    private static final Logger LOGGER = LoggerFactory.getLogger(CustomNotifier.class);



    public CustomNotifier(InstanceRepository repository) {

        super(repository);

    }



    @Override

    protected Mono<Void> doNotify(InstanceEvent event, Instance instance) {

        return Mono.fromRunnable(() -> {

            if (event instanceof InstanceStatusChangedEvent statusChangedEvent) {

                LOGGER.info("Instance {} ({}) is {}", instance.getRegistration().getName(), event.getInstance(),

                        statusChangedEvent.getStatusInfo().getStatus());

            }

            else {

                LOGGER.info("Instance {} ({}) {}", instance.getRegistration().getName(), event.getInstance(),

                        event.getType());

            }

        });

    }

}
```

## Notification Proxy Settings[​](#notification-proxy-settings "Direct link to Notification Proxy Settings")

All Notifiers which are using a `RestTemplate` can be configured to use a proxy.

| Property                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `spring.boot.admin.notify.proxy.host`Proxy-Host for sending notifications- Type: 

  `java.lang.String`                                             |
| `spring.boot.admin.notify.proxy.port`Proxy-Port for sending notifications- Type: 

  `java.lang.Integer`

  0                                         |
| `spring.boot.admin.notify.proxy.password`Proxy-Password for sending notifications (if proxy requires authentication).- Type: 

  `java.lang.String` |
| `spring.boot.admin.notify.proxy.username`Proxy-User for sending notifications (if proxy requires authentication).- Type: 

  `java.lang.String`     |

## Notification Reminder[​](#notification-reminder "Direct link to Notification Reminder")

The `RemindingNotifier` sends reminders for down/offline applications, it delegates the sending of notifications to another notifier.

By default, a reminder is triggered when a registered application changes to `DOWN` or `OFFLINE`. You can alter this behaviour via `setReminderStatuses()`. The reminder ends when either the status changes to a non-triggering status or the regarding application gets deregistered.

By default, the reminders are sent every 10 minutes, to change this use `setReminderPeriod()`. The `RemindingNotifier` itself doesn’t start the background thread to send the reminders, you need to take care of this as shown in the given example below;

How to configure reminders

NotifierConfiguration.java

```
@Configuration

public class NotifierConfiguration {

    @Primary

    @Bean(initMethod = "start", destroyMethod = "stop")

    public RemindingNotifier remindingNotifier(MailNotifier mailNotifier, InstanceRepository repository) {

        RemindingNotifier notifier = new RemindingNotifier(mailNotifier, repository);

        notifier.setReminderPeriod(Duration.ofMinutes(10)); // (1)

        notifier.setCheckReminderInterval(Duration.ofSeconds(10)); //(2)

        return notifier;

    }

}
```

1. The reminders will be sent every 10 minutes.
2. Schedules sending of due reminders every 10 seconds.

The `MailNotifier` is the auto-configured bean (bound to `spring.boot.admin.notify.mail.*`) and is injected here. Declaring your own `MailNotifier` bean makes the auto-configured one back off, so its mail properties would no longer be applied unless you annotate your bean with `@ConfigurationProperties("spring.boot.admin.notify.mail")`.

## Filtering Notifications[​](#filtering-notifications "Direct link to Filtering Notifications")

The `FilteringNotifier` allows you to filter certain notification based on rules you can add/remove at runtime. It delegates the sending of notifications to another notifier.

If you add a `FilteringNotifier` to your `ApplicationContext` a RESTful interface on `notifications/filters` gets available. The restful interface provides the following methods for getting, adding, and deleting notification filters:

* `GET notifications/filters`
* Returns a list of all registered notification filters. Each containing the attributes `id`, `applicationName`, `expiry`, and `expired`.
* `POST notifications/filters?instanceId=<yourInstanceId>&applicationName=<yourApplicationName>&ttl=<yourTtlInMs>`
* Posts a new notification filter for the application/instance of the given `instanceId` or `applicationName`. Either `instanceId` or `applicationName` must be set. The parameter `ttl` is optional and is the lifetime of the filter in milliseconds from now. If it is omitted or negative, the filter does not expire.
* `DELETE notifications/filters/{id}`
* Deletes the notification filter with the requested id from the filters.

You may as well access all notification filter configurations via the main applications view inside SBA client, as seen in the screenshot below.

![Sample notification filters](/4.1.4-SNAPSHOT/assets/images/notification-filter-afa48c90c2d49abec2c974d5d4387a9c.png)

A `FilteringNotifier` might be useful, for instance, if you don’t want to receive notifications when deploying your applications. Before stopping the application, you can add an (expiring) filter via a `POST` request.

How to configure filtering

NotifierConfig.java

```
@Configuration(proxyBeanMethods = false)

public class NotifierConfig {



    @Bean

    @Primary

    public FilteringNotifier filteringNotifier(InstanceRepository repository,

            ObjectProvider<List<Notifier>> otherNotifiers) { // (1)

        CompositeNotifier delegate = new CompositeNotifier(otherNotifiers.getIfAvailable(Collections::emptyList));

        return new FilteringNotifier(delegate, repository);

    }



}
```

1. The `FilteringNotifier` is `@Primary` and delegates to all other `Notifier` beans (zero or more).

To combine filtering with reminding, make the `RemindingNotifier` the `@Primary` bean and let it wrap the `FilteringNotifier`:

NotifierConfig.java

```
@Configuration(proxyBeanMethods = false)

public class NotifierConfig {



    @Bean

    public FilteringNotifier filteringNotifier(InstanceRepository repository, ObjectProvider<Notifier> notifiers) {

        // Resolved lazily at notification time. Resolving eagerly makes the bean depend on the

        // RemindingNotifier below, which depends on this bean again (circular reference).

        Iterable<Notifier> delegates = () -> notifiers.orderedStream()

            .filter((n) -> !(n instanceof RemindingNotifier) && !(n instanceof FilteringNotifier))

            .iterator();

        return new FilteringNotifier(new CompositeNotifier(delegates), repository); // (1)

    }



    @Bean(initMethod = "start", destroyMethod = "stop")

    @Primary

    public RemindingNotifier remindingNotifier(FilteringNotifier filteringNotifier, InstanceRepository repository) { // (2)

        RemindingNotifier notifier = new RemindingNotifier(filteringNotifier, repository);

        notifier.setReminderPeriod(Duration.ofMinutes(10));

        notifier.setCheckReminderInterval(Duration.ofSeconds(10));

        return notifier;

    }



}
```

1. The delegates (e.g. `MailNotifier`) are resolved lazily, when a notification is sent.
2. The `RemindingNotifier` is the primary bean and uses the `FilteringNotifier` as delegate.

The delegates must be resolved lazily: resolving them eagerly would make the `FilteringNotifier` depend on the `@Primary` `RemindingNotifier`, which in turn depends on the `FilteringNotifier` (circular reference). Take the `FilteringNotifier` as a bean method parameter instead of calling `filteringNotifier()` directly, so that there is only a single `FilteringNotifier` bean: filters added via `POST notifications/filters` then apply to the notification chain.

tip

The second example combines the reminding and filtering notifiers. This allows you to get notifications after the deployed application hasn’t restarted in a certain amount of time (until the filter expires).

## Shipped Notifiers[​](#shipped-notifiers "Direct link to Shipped Notifiers")

## [<!-- -->Creating Custom Notifiers](/4.1.4-SNAPSHOT/docs/server/notifications/custom-notifiers.md)

[Spring Boot Admin makes it easy to create custom notifiers to integrate with your preferred notification channels. You](/4.1.4-SNAPSHOT/docs/server/notifications/custom-notifiers.md)

## [<!-- -->DingTalk Notifications](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-dingtalk.md)

[To enable DingTalk notifications you need to create and authorize a dingtalk bot and set the appropriate configuration properties for webhookUrl and secret.](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-dingtalk.md)

## [<!-- -->Discord Notifications](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-discord.md)

[To enable Discord notifications you need to create a webhook and set the appropriate configuration property.](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-discord.md)

## [<!-- -->Hipchat Notifications](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-hipchat.md)

[To enable Hipchat notifications you need to create an API token on your Hipchat account and set the appropriate configuration properties.](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-hipchat.md)

## [<!-- -->Let’s Chat Notifications](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-lets-chat.md)

[To enable Let’s Chat notifications you need to add the host url and add the API token and username from Let’s Chat](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-lets-chat.md)

## [<!-- -->Mail Notifications](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-mail.md)

[Mail notifications will be delivered as HTML emails rendered using Thymeleaf templates.](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-mail.md)

## [<!-- -->Mattermost Notifications](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-mattermost.md)

[To enable Mattermost notifications you need to add a bot account under integrations on your Mattermost server and configure it appropriately.](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-mattermost.md)

## [<!-- -->Microsoft Teams Notifications](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-msteams.md)

[To enable Microsoft Teams notifications, you need to set up a connector webhook url and set the appropriate configuration property.](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-msteams.md)

## [<!-- -->RocketChat Notifications](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-rocketchat.md)

[To enable Rocket.Chat notifications you need a personal token access and create a room to send message with this token](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-rocketchat.md)

## [<!-- -->Slack Notifications](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-slack.md)

[To enable Slack notifications you need to add an incoming Webhook under custom integrations on your Slack account and configure it appropriately.](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-slack.md)

## [<!-- -->Telegram Notifications](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-telegram.md)

[To enable Telegram notifications you need to create and authorize a telegram bot and set the appropriate configuration properties for auth-token and chat-id.](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-telegram.md)

## [<!-- -->Webex Notifications](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-webex.md)

[To enable Webex notifications, you need to set the appropriate configuration properties for auth-token and room-id.](/4.1.4-SNAPSHOT/docs/server/notifications/notifier-webex.md)
