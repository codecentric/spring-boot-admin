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

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.test.StepVerifier;
import reactor.test.publisher.TestPublisher;

import de.codecentric.boot.admin.server.domain.entities.Instance;
import de.codecentric.boot.admin.server.domain.entities.InstanceRepository;
import de.codecentric.boot.admin.server.domain.events.InstanceDeregisteredEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceEndpointsDetectedEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceStatusChangedEvent;
import de.codecentric.boot.admin.server.domain.values.Endpoints;
import de.codecentric.boot.admin.server.domain.values.InstanceId;
import de.codecentric.boot.admin.server.domain.values.Registration;
import de.codecentric.boot.admin.server.domain.values.StatusInfo;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class RemindingNotifierTest {

	private static final Instance instance1 = Instance.create(InstanceId.of("id-1"))
		.register(Registration.create("App", "https://health").build())
		.withStatusInfo(StatusInfo.ofDown());

	private static final Instance instance2 = Instance.create(InstanceId.of("id-2"))
		.register(Registration.create("App", "https://health").build())
		.withStatusInfo(StatusInfo.ofDown());

	private static final InstanceEvent appDown = new InstanceStatusChangedEvent(instance1.getId(), 0L,
			StatusInfo.ofDown());

	private static final InstanceEvent appUp = new InstanceStatusChangedEvent(instance1.getId(), 0L, StatusInfo.ofUp());

	private static final InstanceEvent appEndpointsDiscovered = new InstanceEndpointsDetectedEvent(instance1.getId(),
			0L, Endpoints.empty());

	private static final InstanceEvent appDeregister = new InstanceDeregisteredEvent(instance1.getId(), 0L);

	private static final InstanceEvent otherAppUp = new InstanceStatusChangedEvent(instance2.getId(), 0L,
			StatusInfo.ofUp());

	private static final InstanceEndpointsDetectedEvent errorTriggeringEvent = new InstanceEndpointsDetectedEvent(
			instance1.getId(), 999L, Endpoints.empty());

	private InstanceRepository repository;

	@BeforeEach
	void setUp() {
		this.repository = mock(InstanceRepository.class);
		when(this.repository.find(any())).thenReturn(Mono.empty());
		when(this.repository.find(instance1.getId())).thenReturn(Mono.just(instance1));
		when(this.repository.find(instance2.getId())).thenReturn(Mono.just(instance2));
	}

	@ParameterizedTest
	@NullSource
	void should_throw_on_invalid_ctor(Iterable<Notifier> delegates) {
		assertThatThrownBy(() -> new CompositeNotifier(delegates)).isInstanceOf(IllegalArgumentException.class);
	}

	@Test
	void should_skip_a_reminder_that_is_still_being_delivered() {
		Notifier notifier = mock(Notifier.class);
		when(notifier.notify(any())).thenReturn(Mono.empty());
		RemindingNotifier reminder = new RemindingNotifier(notifier, this.repository);
		reminder.setReminderPeriod(Duration.ofHours(1));
		InstanceEvent down = new InstanceStatusChangedEvent(instance1.getId(), 0L, Instant.EPOCH, StatusInfo.ofDown());
		StepVerifier.create(reminder.notify(down)).verifyComplete();

		TestPublisher<Void> pending = TestPublisher.create();
		when(notifier.notify(down)).thenReturn(pending.mono());
		clearInvocations(notifier);
		StepVerifier.create(reminder.sendReminders()).then(() -> {
			pending.assertSubscribers(1);
			StepVerifier.create(reminder.sendReminders()).expectComplete().verify(Duration.ofSeconds(1));
			verify(notifier).notify(down);
			pending.complete();
		}).verifyComplete();
		StepVerifier.create(reminder.sendReminders()).verifyComplete();
		verify(notifier).notify(down);
	}

	@Test
	void should_retry_a_cancelled_delivery_on_the_next_check() {
		Notifier notifier = mock(Notifier.class);
		when(notifier.notify(any())).thenReturn(Mono.empty());
		RemindingNotifier reminder = new RemindingNotifier(notifier, this.repository);
		reminder.setReminderPeriod(Duration.ofHours(1));
		InstanceEvent down = new InstanceStatusChangedEvent(instance1.getId(), 0L, Instant.EPOCH, StatusInfo.ofDown());
		StepVerifier.create(reminder.notify(down)).verifyComplete();

		TestPublisher<Void> pending = TestPublisher.create();
		when(notifier.notify(down)).thenReturn(pending.mono(), Mono.empty());
		StepVerifier.create(reminder.sendReminders()).then(() -> pending.assertSubscribers(1)).thenCancel().verify();
		pending.assertCancelled();
		clearInvocations(notifier);
		StepVerifier.create(reminder.sendReminders()).verifyComplete();
		verify(notifier).notify(down);
	}

	@Test
	void should_remind_only_down_events() {
		TestNotifier notifier = new TestNotifier();
		RemindingNotifier reminder = new RemindingNotifier(notifier, this.repository);
		reminder.setReminderPeriod(Duration.ZERO);

		StepVerifier.create(reminder.notify(appDown)).verifyComplete();
		StepVerifier.create(reminder.notify(appEndpointsDiscovered)).verifyComplete();
		StepVerifier.create(reminder.notify(otherAppUp)).verifyComplete();

		await().pollDelay(Duration.ofMillis(10))
			.untilAsserted(() -> StepVerifier.create(reminder.sendReminders()).verifyComplete());
		await().pollDelay(Duration.ofMillis(10))
			.untilAsserted(() -> StepVerifier.create(reminder.sendReminders()).verifyComplete());

		assertThat(notifier.getEvents()).containsExactlyInAnyOrder(appDown, appEndpointsDiscovered, otherAppUp, appDown,
				appDown);
	}

	@Test
	void should_not_remind_remind_after_up() {
		TestNotifier notifier = new TestNotifier();
		RemindingNotifier reminder = new RemindingNotifier(notifier, this.repository);
		reminder.setReminderPeriod(Duration.ZERO);

		StepVerifier.create(reminder.notify(appDown)).verifyComplete();
		StepVerifier.create(reminder.notify(appUp)).verifyComplete();
		StepVerifier.create(reminder.sendReminders()).verifyComplete();

		assertThat(notifier.getEvents()).containsExactlyInAnyOrder(appDown, appUp);
	}

	@Test
	void should_not_remind_remind_after_deregister() {
		TestNotifier notifier = new TestNotifier();
		RemindingNotifier reminder = new RemindingNotifier(notifier, this.repository);
		reminder.setReminderPeriod(Duration.ZERO);

		StepVerifier.create(reminder.notify(appDown)).verifyComplete();
		StepVerifier.create(reminder.notify(appDeregister)).verifyComplete();
		StepVerifier.create(reminder.sendReminders()).verifyComplete();

		assertThat(notifier.getEvents()).containsExactlyInAnyOrder(appDown, appDeregister);
	}

	@Test
	void should_not_remind_remind_before_period_ends() {
		TestNotifier notifier = new TestNotifier();
		RemindingNotifier reminder = new RemindingNotifier(notifier, this.repository);
		reminder.setReminderPeriod(Duration.ofHours(24));

		StepVerifier.create(reminder.notify(appDown)).verifyComplete();
		StepVerifier.create(reminder.sendReminders()).verifyComplete();

		assertThat(notifier.getEvents()).containsExactlyInAnyOrder(appDown);
	}

	@Test
	void should_resubscribe_after_error() {
		TestPublisher<InstanceEvent> eventPublisher = TestPublisher.create();

		Flux<InstanceEvent> emittedNotifications = Flux.create((emitter) -> {
			Notifier notifier = (event) -> {
				emitter.next(event);
				if (event.equals(errorTriggeringEvent)) {
					return Mono.error(new IllegalArgumentException("TEST-ERROR"));
				}
				return Mono.empty();
			};

			RemindingNotifier reminder = new RemindingNotifier(notifier, this.repository);
			eventPublisher.flux().flatMap(reminder::notify).subscribe();
			reminder.setCheckReminderInterval(Duration.ofMillis(10));
			reminder.setReminderPeriod(Duration.ofMillis(10));
			reminder.start();
		});

		StepVerifier.create(emittedNotifications)
			.expectSubscription()
			.then(() -> eventPublisher.next(appDown))
			.expectNext(appDown, appDown)
			.then(() -> eventPublisher.next(errorTriggeringEvent))
			.thenConsumeWhile((e) -> !e.equals(errorTriggeringEvent))
			.expectNext(errorTriggeringEvent, appDown, appDown)
			.thenCancel()
			.verify();
	}

	@ParameterizedTest
	@ValueSource(booleans = { false, true })
	void should_isolate_reminder_failures_and_retry_only_failed_notifications(boolean synchronousFailure) {
		Notifier notifier = mock(Notifier.class);
		when(notifier.notify(any())).thenReturn(Mono.empty());
		RemindingNotifier reminder = new RemindingNotifier(notifier, this.repository);
		reminder.setReminderPeriod(Duration.ofHours(1));
		InstanceEvent firstDown = new InstanceStatusChangedEvent(instance1.getId(), 0L, Instant.EPOCH,
				StatusInfo.ofDown());
		InstanceEvent secondDown = new InstanceStatusChangedEvent(instance2.getId(), 0L, Instant.EPOCH,
				StatusInfo.ofDown());
		StepVerifier.create(reminder.notify(firstDown)).verifyComplete();
		StepVerifier.create(reminder.notify(secondDown)).verifyComplete();
		clearInvocations(notifier);

		IllegalStateException failure = new IllegalStateException("Notification failed");
		if (synchronousFailure) {
			when(notifier.notify(firstDown)).thenThrow(failure).thenReturn(Mono.empty());
		}
		else {
			when(notifier.notify(firstDown)).thenReturn(Mono.error(failure), Mono.empty());
		}

		StepVerifier.create(reminder.sendReminders()).verifyComplete();
		verify(notifier).notify(firstDown);
		verify(notifier).notify(secondDown);
		clearInvocations(notifier);

		StepVerifier.create(reminder.sendReminders()).verifyComplete();
		verify(notifier).notify(firstDown);
		verify(notifier, never()).notify(secondDown);
		clearInvocations(notifier);

		StepVerifier.create(reminder.sendReminders()).verifyComplete();
		verifyNoInteractions(notifier);
	}

	@Test
	void should_not_cancel_another_in_flight_reminder_when_one_fails() {
		Notifier notifier = mock(Notifier.class);
		when(notifier.notify(any())).thenReturn(Mono.empty());
		RemindingNotifier reminder = new RemindingNotifier(notifier, this.repository);
		reminder.setReminderPeriod(Duration.ofHours(1));
		InstanceEvent firstDown = new InstanceStatusChangedEvent(instance1.getId(), 0L, Instant.EPOCH,
				StatusInfo.ofDown());
		InstanceEvent secondDown = new InstanceStatusChangedEvent(instance2.getId(), 0L, Instant.EPOCH,
				StatusInfo.ofDown());
		StepVerifier.create(reminder.notify(firstDown)).verifyComplete();
		StepVerifier.create(reminder.notify(secondDown)).verifyComplete();
		TestPublisher<Void> failed = TestPublisher.create();
		TestPublisher<Void> pending = TestPublisher.create();
		when(notifier.notify(firstDown)).thenReturn(failed.mono());
		when(notifier.notify(secondDown)).thenReturn(pending.mono());

		StepVerifier.create(reminder.sendReminders()).then(() -> {
			failed.assertSubscribers(1);
			pending.assertSubscribers(1);
			failed.error(new IllegalStateException("Notification failed"));
			pending.assertNotCancelled();
			pending.complete();
		}).verifyComplete();
	}

	@SuppressWarnings("deprecation")
	@Test
	void should_support_deprecated_check_reminder_inverval_setter() {
		TestPublisher<InstanceEvent> eventPublisher = TestPublisher.create();

		Flux<InstanceEvent> emittedNotifications = Flux.create((emitter) -> {
			Notifier notifier = (event) -> {
				emitter.next(event);
				return Mono.empty();
			};

			RemindingNotifier reminder = new RemindingNotifier(notifier, this.repository);
			eventPublisher.flux().flatMap(reminder::notify).subscribe();

			reminder.setCheckReminderInverval(Duration.ofMillis(10));
			reminder.setReminderPeriod(Duration.ofMillis(10));
			reminder.start();
		});

		StepVerifier.create(emittedNotifications)
			.expectSubscription()
			.then(() -> eventPublisher.next(appDown))
			.expectNext(appDown, appDown)
			.thenCancel()
			.verify();
	}

	@Test
	void should_remind_the_latest_failure_when_a_down_instance_goes_offline() {
		TestNotifier notifier = new TestNotifier();
		RemindingNotifier reminder = new RemindingNotifier(notifier, this.repository);
		InstanceEvent down = new InstanceStatusChangedEvent(instance1.getId(), 1L, Instant.EPOCH, StatusInfo.ofDown());
		InstanceEvent offline = new InstanceStatusChangedEvent(instance1.getId(), 2L, Instant.EPOCH.plusSeconds(30),
				StatusInfo.ofOffline());

		StepVerifier.create(reminder.notify(down)).verifyComplete();
		StepVerifier.create(reminder.notify(offline)).verifyComplete();
		StepVerifier.create(reminder.sendReminders()).verifyComplete();

		assertThat(notifier.getEvents()).containsExactly(down, offline, offline);
	}

	@Test
	void should_ignore_a_late_completion_of_an_older_alert() {
		Notifier notifier = mock(Notifier.class);
		TestPublisher<Void> pending = TestPublisher.create();
		InstanceEvent offline = new InstanceStatusChangedEvent(instance1.getId(), 1L, Instant.EPOCH,
				StatusInfo.ofOffline());
		when(notifier.notify(appDown)).thenReturn(pending.mono());
		when(notifier.notify(offline)).thenReturn(Mono.empty());
		RemindingNotifier reminder = new RemindingNotifier(notifier, this.repository);

		reminder.notify(appDown).subscribe();
		StepVerifier.create(reminder.notify(offline)).verifyComplete();
		pending.complete();
		clearInvocations(notifier);
		StepVerifier.create(reminder.sendReminders()).verifyComplete();
		verify(notifier).notify(offline);
	}

	@Test
	void should_keep_a_new_outage_when_an_earlier_recovery_finishes_late() {
		Notifier notifier = mock(Notifier.class);
		TestPublisher<Void> pending = TestPublisher.create();
		InstanceEvent down = new InstanceStatusChangedEvent(instance1.getId(), 1L, Instant.EPOCH, StatusInfo.ofDown());
		when(notifier.notify(appUp)).thenReturn(pending.mono());
		when(notifier.notify(down)).thenReturn(Mono.empty());
		RemindingNotifier reminder = new RemindingNotifier(notifier, this.repository);

		reminder.notify(appUp).subscribe();
		StepVerifier.create(reminder.notify(down)).verifyComplete();
		pending.complete();
		clearInvocations(notifier);
		StepVerifier.create(reminder.sendReminders()).verifyComplete();
		verify(notifier).notify(down);
	}

	@Test
	void should_keep_a_pending_outage_when_endpoints_are_updated() {
		Notifier notifier = mock(Notifier.class);
		TestPublisher<Void> pending = TestPublisher.create();
		InstanceEvent down = new InstanceStatusChangedEvent(instance1.getId(), 1L, Instant.EPOCH, StatusInfo.ofDown());
		InstanceEvent endpoints = new InstanceEndpointsDetectedEvent(instance1.getId(), 2L, Endpoints.empty());
		when(notifier.notify(down)).thenReturn(pending.mono(), Mono.empty());
		when(notifier.notify(endpoints)).thenReturn(Mono.empty());
		RemindingNotifier reminder = new RemindingNotifier(notifier, this.repository);

		reminder.notify(down).subscribe();
		StepVerifier.create(reminder.notify(endpoints)).verifyComplete();
		pending.complete();
		clearInvocations(notifier);
		StepVerifier.create(reminder.sendReminders()).verifyComplete();
		verify(notifier).notify(down);
	}

	@Test
	void should_not_restart_reminder_when_a_late_down_delivery_completes_after_recovery() {
		Notifier notifier = mock(Notifier.class);
		TestPublisher<Void> pending = TestPublisher.create();
		InstanceEvent down = new InstanceStatusChangedEvent(instance1.getId(), 1L, Instant.EPOCH, StatusInfo.ofDown());
		InstanceEvent up = new InstanceStatusChangedEvent(instance1.getId(), 2L, StatusInfo.ofUp());
		when(notifier.notify(down)).thenReturn(pending.mono());
		when(notifier.notify(up)).thenReturn(Mono.empty());
		RemindingNotifier reminder = new RemindingNotifier(notifier, this.repository);

		reminder.notify(down).subscribe();
		StepVerifier.create(reminder.notify(up)).verifyComplete();
		pending.complete();
		clearInvocations(notifier);
		StepVerifier.create(reminder.sendReminders()).verifyComplete();

		verifyNoInteractions(notifier);
	}

	@Test
	void should_stop_reminding_when_recovery_follows_delivery_immediately() {
		TestNotifier notifier = new TestNotifier();
		RemindingNotifier reminder = new RemindingNotifier(notifier, this.repository);
		InstanceEvent down = new InstanceStatusChangedEvent(instance1.getId(), 1L, Instant.EPOCH, StatusInfo.ofDown());
		InstanceEvent up = new InstanceStatusChangedEvent(instance1.getId(), 2L, StatusInfo.ofUp());

		StepVerifier.create(reminder.notify(down).then(reminder.notify(up))).verifyComplete();
		StepVerifier.create(reminder.sendReminders()).verifyComplete();

		assertThat(notifier.getEvents()).containsExactly(down, up);
	}

}
