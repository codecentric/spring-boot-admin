/*
 * Copyright 2014-2023 the original author or authors.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

package de.codecentric.boot.admin.server.notify;

import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.concurrent.ConcurrentHashMap;
import java.util.logging.Level;

import lombok.Getter;
import lombok.Setter;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.util.Assert;
import reactor.core.Disposable;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.publisher.SignalType;
import reactor.core.scheduler.Scheduler;
import reactor.core.scheduler.Schedulers;
import reactor.util.retry.Retry;

import de.codecentric.boot.admin.server.domain.entities.Instance;
import de.codecentric.boot.admin.server.domain.entities.InstanceRepository;
import de.codecentric.boot.admin.server.domain.events.InstanceDeregisteredEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceStatusChangedEvent;
import de.codecentric.boot.admin.server.domain.values.InstanceId;

/**
 * Notifier that reminds certain statuses to send reminder notification using a delegate.
 *
 * @author Johannes Edmeier
 */
@Slf4j
public class RemindingNotifier extends AbstractEventNotifier {

	private final ConcurrentHashMap<InstanceId, Reminder> reminders = new ConcurrentHashMap<>();

	private final ConcurrentHashMap<InstanceId, Long> latestVersions = new ConcurrentHashMap<>();

	private final Notifier delegate;

	private final InstanceRepository repository;

	private Duration checkReminderInterval = Duration.ofSeconds(10);

	@Setter
	private Duration reminderPeriod = Duration.ofMinutes(10);

	private String[] reminderStatuses = { "DOWN", "OFFLINE" };

	@Nullable private Disposable subscription;

	@Nullable private Scheduler reminderScheduler;

	public RemindingNotifier(Notifier delegate, InstanceRepository repository) {
		super(repository);
		Assert.notNull(delegate, "'delegate' must not be null!");
		this.delegate = delegate;
		this.repository = repository;
	}

	@Override
	public Mono<Void> doNotify(InstanceEvent event, Instance instance) {
		return Mono.defer(() -> {
			this.latestVersions.merge(event.getInstance(), event.getVersion(), Math::max);
			return this.delegate.notify(event);
		}).doOnTerminate(() -> {
			if (shouldEndReminder(event)) {
				this.reminders.remove(event.getInstance());
			}
			else if (shouldStartReminder(event) && !isSuperseded(event)) {
				this.reminders.compute(event.getInstance(), (id, current) -> {
					if (current == null) {
						return new Reminder(event);
					}
					if (event.getVersion() > current.event.getVersion()) {
						current.event = event;
					}
					return current;
				});
			}
		}).onErrorResume((e) -> Mono.empty());
	}

	public void start() {
		this.reminderScheduler = Schedulers.newSingle("reminders");
		this.subscription = Flux.interval(this.checkReminderInterval, this.reminderScheduler)
			.log(log.getName(), Level.FINEST)
			.doOnSubscribe((s) -> log.debug("Started reminders"))
			.flatMap((i) -> this.sendReminders())
			.retryWhen(Retry.indefinitely()
				.doBeforeRetry((s) -> log.warn("Unexpected error when sending reminders", s.failure())))
			.subscribe();
	}

	public void stop() {
		if (this.subscription != null && !this.subscription.isDisposed()) {
			log.debug("stopped reminders");
			this.subscription.dispose();
			this.subscription = null;
		}
		if (this.reminderScheduler != null) {
			this.reminderScheduler.dispose();
			this.reminderScheduler = null;
		}
	}

	protected Mono<Void> sendReminders() {
		Instant now = Instant.now();

		return Flux.fromIterable(this.reminders.values()).flatMap((reminder) -> Mono.defer(() -> {
			if (!reminder.startIfDue(now, this.reminderPeriod)) {
				return Mono.empty();
			}
			InstanceId id = reminder.getEvent().getInstance();
			// In a cluster this node may miss events for instances it no longer owns; the
			// repository is shared, so it tells whether the reminder is still valid.
			return Mono.defer(() -> this.repository.find(id))
				.filter((instance) -> instance.isRegistered()
						&& Arrays.binarySearch(this.reminderStatuses, instance.getStatusInfo().getStatus()) >= 0)
				.switchIfEmpty(Mono.<Instance>fromRunnable(() -> this.reminders.remove(id, reminder)))
				.flatMap((instance) -> this.delegate.notify(reminder.getEvent()))
				.doFinally(reminder::finishDelivery)
				.onErrorResume((error) -> {
					log.warn("Failed to send reminder for instance {}", reminder.getEvent().getInstance(), error);
					return Mono.empty();
				});
		})).then();
	}

	private boolean isSuperseded(InstanceEvent event) {
		Long latest = this.latestVersions.get(event.getInstance());
		return latest != null && latest > event.getVersion();
	}

	protected boolean shouldStartReminder(InstanceEvent event) {
		if (event instanceof InstanceStatusChangedEvent statusChangedEvent) {
			return Arrays.binarySearch(this.reminderStatuses, statusChangedEvent.getStatusInfo().getStatus()) >= 0;
		}
		return false;
	}

	protected boolean shouldEndReminder(InstanceEvent event) {
		if (event instanceof InstanceDeregisteredEvent) {
			return true;
		}
		if (event instanceof InstanceStatusChangedEvent statusChangedEvent) {
			return Arrays.binarySearch(this.reminderStatuses, statusChangedEvent.getStatusInfo().getStatus()) < 0;
		}
		return false;
	}

	public void setReminderStatuses(String[] reminderStatuses) {
		String[] copy = Arrays.copyOf(reminderStatuses, reminderStatuses.length);
		Arrays.sort(copy);
		this.reminderStatuses = copy;
	}

	/**
	 * Set the interval used to check for reminders.
	 * @param checkReminderInterval the interval used to check for reminders
	 */
	public void setCheckReminderInterval(Duration checkReminderInterval) {
		this.checkReminderInterval = checkReminderInterval;
	}

	/**
	 * Set the interval used to check for reminders.
	 * @param checkReminderInterval the interval used to check for reminders
	 * @deprecated use {@link #setCheckReminderInterval(Duration)} instead.
	 */
	@Deprecated
	public void setCheckReminderInverval(Duration checkReminderInterval) {
		setCheckReminderInterval(checkReminderInterval);
	}

	protected static final class Reminder {

		@Getter
		private volatile InstanceEvent event;

		@Setter
		@Getter
		private volatile Instant lastNotification;

		private boolean delivering;

		private Reminder(InstanceEvent event) {
			this.event = event;
			this.lastNotification = event.getTimestamp();
		}

		private synchronized boolean startIfDue(Instant now, Duration period) {
			if (this.delivering || !this.lastNotification.plus(period).isBefore(now)) {
				return false;
			}
			this.delivering = true;
			return true;
		}

		private synchronized void finishDelivery(SignalType signal) {
			if (signal == SignalType.ON_COMPLETE) {
				this.lastNotification = Instant.now();
			}
			this.delivering = false;
		}

	}

}
