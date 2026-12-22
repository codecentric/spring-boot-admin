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

package de.codecentric.boot.admin.server.services;

import java.time.Duration;
import java.util.concurrent.atomic.AtomicBoolean;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.ApplicationContext;
import org.springframework.context.event.ContextClosedEvent;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.test.publisher.TestPublisher;

import de.codecentric.boot.admin.server.domain.entities.Instance;
import de.codecentric.boot.admin.server.domain.events.InstanceDeregisteredEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceInfoChangedEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceRegisteredEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceRegistrationUpdatedEvent;
import de.codecentric.boot.admin.server.domain.values.Info;
import de.codecentric.boot.admin.server.domain.values.InstanceId;
import de.codecentric.boot.admin.server.domain.values.Registration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.atLeast;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(OutputCaptureExtension.class)
class StatusUpdateTriggerTest {

	private final Instance instance = Instance.create(InstanceId.of("id-1"))
		.register(Registration.create("foo", "http://health-1").build());

	private final StatusUpdater updater = mock(StatusUpdater.class);

	private final TestPublisher<InstanceEvent> events = TestPublisher.create();

	private StatusUpdateTrigger trigger;

	@BeforeEach
	void setUp() {
		when(this.updater.updateStatus(any(InstanceId.class))).thenReturn(Mono.empty());
		when(this.updater.timeout(any())).thenReturn(this.updater);

		this.trigger = new StatusUpdateTrigger(this.updater, this.events.flux(), Duration.ofSeconds(10),
				Duration.ofSeconds(10), Duration.ofSeconds(60));
		this.trigger.start();
		await().until(this.events::wasSubscribed);
	}

	@Test
	void should_stop_polling_after_deregistration_even_if_an_update_finishes_later() {
		this.trigger.stop();
		TestPublisher<Void> pending = TestPublisher.create();
		when(this.updater.updateStatus(this.instance.getId())).thenReturn(pending.mono(), Mono.empty());
		TestPublisher<InstanceEvent> changes = TestPublisher.create();
		StatusUpdateTrigger monitor = new StatusUpdateTrigger(this.updater, changes.flux(), Duration.ofMillis(20),
				Duration.ZERO, Duration.ofSeconds(1));
		try {
			monitor.start();
			await().until(changes::wasSubscribed);
			InstanceId id = this.instance.getId();
			changes.next(new InstanceRegisteredEvent(id, 1L, this.instance.getRegistration()));
			pending.assertSubscribers(1);
			changes.next(new InstanceDeregisteredEvent(id, 2L));
			pending.complete();

			InstanceId active = InstanceId.of("active");
			changes.next(new InstanceRegistrationUpdatedEvent(active, 1L, this.instance.getRegistration()));
			await().untilAsserted(() -> verify(this.updater, atLeast(3)).updateStatus(active));
			verify(this.updater).updateStatus(id);
			changes.next(new InstanceRegisteredEvent(id, 3L, this.instance.getRegistration()));
			await().untilAsserted(() -> verify(this.updater, atLeast(3)).updateStatus(id));
		}
		finally {
			monitor.stop();
		}
	}

	@Test
	void should_start_and_stop_monitor() {
		// given
		this.trigger.stop();
		this.trigger.setInterval(Duration.ofMillis(10));
		this.trigger.setLifetime(Duration.ofMillis(10));
		this.trigger.start();
		await().until(this.events::wasSubscribed);

		this.events.next(new InstanceRegisteredEvent(this.instance.getId(), 0L, this.instance.getRegistration()));
		// it should start updating one time for registration and at least once for
		// monitor
		await().atMost(Duration.ofMillis(50))
			.pollInterval(Duration.ofMillis(10))
			.untilAsserted(() -> verify(this.updater, atLeast(2)).updateStatus(this.instance.getId()));

		// given long lifetime
		this.trigger.setLifetime(Duration.ofSeconds(10));
		clearInvocations(this.updater);
		// when the lifetime is not expired should never update
		await().pollDelay(Duration.ofMillis(50))
			.untilAsserted(() -> verify(this.updater, never()).updateStatus(any(InstanceId.class)));

		this.trigger.setLifetime(Duration.ofMillis(10));
		this.trigger.stop();
		clearInvocations(this.updater);
		// when trigger ist destroyed it should stop updating
		await().pollDelay(Duration.ofMillis(15))
			.untilAsserted(() -> verify(this.updater, never()).updateStatus(any(InstanceId.class)));
	}

	@Test
	void should_not_update_when_stopped() {
		// when registered event is emitted but the trigger has been stopped
		this.trigger.stop();
		clearInvocations(this.updater);
		this.events.next(new InstanceRegisteredEvent(this.instance.getId(), this.instance.getVersion(),
				this.instance.getRegistration()));
		// then should not update
		verify(this.updater, never()).updateStatus(this.instance.getId());
	}

	@Test
	void should_cancel_in_flight_update_when_context_closes() {
		AtomicBoolean cancelled = new AtomicBoolean();
		when(this.updater.updateStatus(any())).thenReturn(Mono.<Void>never().doOnCancel(() -> cancelled.set(true)));

		this.events.next(new InstanceRegisteredEvent(this.instance.getId(), this.instance.getVersion(),
				this.instance.getRegistration()));
		this.trigger.onApplicationEvent(new ContextClosedEvent(mock(ApplicationContext.class)));

		await().untilTrue(cancelled);
	}

	@Test
	void should_update_on_instance_registered_event() {
		// when registered event is emitted
		this.events.next(new InstanceRegisteredEvent(this.instance.getId(), this.instance.getVersion(),
				this.instance.getRegistration()));
		// then should update
		verify(this.updater, times(1)).updateStatus(this.instance.getId());
	}

	@Test
	void should_update_on_instance_registration_update_event() {
		// when registered event is emitted
		this.events.next(new InstanceRegistrationUpdatedEvent(this.instance.getId(), this.instance.getVersion(),
				this.instance.getRegistration()));
		// then should update
		verify(this.updater, times(1)).updateStatus(this.instance.getId());
	}

	@Test
	void should_not_update_on_non_relevant_event() {
		// when some non-registered event is emitted
		this.events.next(new InstanceInfoChangedEvent(this.instance.getId(), this.instance.getVersion(), Info.empty()));
		// then should not update
		verify(this.updater, never()).updateStatus(this.instance.getId());
	}

	@Test
	void should_continue_update_after_error() {
		// when status-change event is emitted and an error is emitted
		when(this.updater.updateStatus(any())).thenReturn(Mono.error(IllegalStateException::new))
			.thenReturn(Mono.empty());

		this.events.next(new InstanceRegistrationUpdatedEvent(this.instance.getId(), this.instance.getVersion(),
				this.instance.getRegistration()));
		this.events.next(new InstanceRegistrationUpdatedEvent(this.instance.getId(), this.instance.getVersion(),
				this.instance.getRegistration()));

		// then should update
		verify(this.updater, times(2)).updateStatus(this.instance.getId());
	}

	@Test
	void should_check_instance_with_status_interval_metadata_more_often() {
		this.events.next(new InstanceRegisteredEvent(this.instance.getId(), 0L, registration("20ms")));

		await().atMost(Duration.ofSeconds(1))
			.untilAsserted(() -> verify(this.updater, atLeast(3)).updateStatus(this.instance.getId()));
		verify(this.updater, atLeastOnce()).timeout(Duration.ofMillis(20));
	}

	@Test
	void should_check_instance_with_status_interval_metadata_less_often() {
		this.trigger.stop();
		StatusUpdateTrigger fastTrigger = new StatusUpdateTrigger(this.updater, this.events.flux(),
				Duration.ofMillis(10), Duration.ofMillis(10), Duration.ofSeconds(1));
		try {
			fastTrigger.start();
			this.events.next(new InstanceRegisteredEvent(this.instance.getId(), 0L, registration("10s")));

			await().pollDelay(Duration.ofMillis(200))
				.untilAsserted(() -> verify(this.updater, times(1)).updateStatus(this.instance.getId()));
		}
		finally {
			fastTrigger.stop();
		}
	}

	@Test
	void should_use_global_interval_without_status_interval_metadata() {
		this.events.next(new InstanceRegisteredEvent(this.instance.getId(), 0L, this.instance.getRegistration()));

		await().pollDelay(Duration.ofMillis(200))
			.untilAsserted(() -> verify(this.updater, times(1)).updateStatus(this.instance.getId()));
		verify(this.updater).timeout(Duration.ofSeconds(10));
	}

	@Test
	void should_use_global_interval_after_status_interval_metadata_is_removed() {
		this.events.next(new InstanceRegisteredEvent(this.instance.getId(), 0L, registration("20ms")));
		await().atMost(Duration.ofSeconds(1))
			.untilAsserted(() -> verify(this.updater, atLeast(3)).updateStatus(this.instance.getId()));

		this.events
			.next(new InstanceRegistrationUpdatedEvent(this.instance.getId(), 1L, this.instance.getRegistration()));
		clearInvocations(this.updater);
		await().pollDelay(Duration.ofMillis(200))
			.untilAsserted(() -> verify(this.updater, never()).updateStatus(this.instance.getId()));
	}

	@ParameterizedTest
	@ValueSource(strings = { "abc", "-5s", "0ms" })
	void should_warn_and_use_global_interval_for_invalid_status_interval_metadata(String value, CapturedOutput output) {
		this.events.next(new InstanceRegisteredEvent(this.instance.getId(), 0L, registration(value)));

		await().pollDelay(Duration.ofMillis(200))
			.untilAsserted(() -> verify(this.updater, times(1)).updateStatus(this.instance.getId()));
		verify(this.updater).timeout(Duration.ofSeconds(10));
		assertThat(output).contains("Invalid status-interval '" + value + "' for instance id-1");
	}

	@Test
	void should_apply_status_interval_metadata_of_existing_instances_on_start() {
		this.trigger.stop();
		clearInvocations(this.updater);
		Instance existing = Instance.create(this.instance.getId()).register(registration("20ms"));

		StatusUpdateTrigger trigger = new StatusUpdateTrigger(this.updater, Flux.empty(), Flux.just(existing),
				Duration.ofDays(1), Duration.ofDays(1), Duration.ofDays(1));
		try {
			trigger.start();
			await().atMost(Duration.ofSeconds(1))
				.untilAsserted(() -> verify(this.updater, atLeast(3)).updateStatus(this.instance.getId()));
		}
		finally {
			trigger.stop();
		}
	}

	private static Registration registration(String statusInterval) {
		return Registration.create("foo", "http://health-1")
			.metadata(StatusUpdateTrigger.STATUS_INTERVAL_METADATA_KEY, statusInterval)
			.build();
	}

	@Test
	void should_update_existing_instances_on_start() {
		this.trigger.stop();
		clearInvocations(this.updater);

		StatusUpdateTrigger trigger = new StatusUpdateTrigger(this.updater, Flux.empty(), Duration.ofDays(1),
				Duration.ofDays(1), Duration.ofDays(1), Flux.just(this.instance.getId()));
		try {
			trigger.start();
			await().atMost(Duration.ofSeconds(1))
				.untilAsserted(() -> verify(this.updater, times(1)).updateStatus(this.instance.getId()));
		}
		finally {
			trigger.stop();
		}
	}

}
