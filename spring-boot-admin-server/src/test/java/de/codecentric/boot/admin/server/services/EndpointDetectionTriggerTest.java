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
import java.util.concurrent.TimeoutException;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Mono;
import reactor.test.StepVerifier;
import reactor.test.publisher.TestPublisher;

import de.codecentric.boot.admin.server.domain.entities.Instance;
import de.codecentric.boot.admin.server.domain.events.InstanceEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceRegisteredEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceRegistrationUpdatedEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceStatusChangedEvent;
import de.codecentric.boot.admin.server.domain.values.InstanceId;
import de.codecentric.boot.admin.server.domain.values.Registration;
import de.codecentric.boot.admin.server.domain.values.StatusInfo;

import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class EndpointDetectionTriggerTest {

	private final Instance instance = Instance.create(InstanceId.of("id-1"))
		.register(Registration.create("foo", "http://health-1").build());

	private final TestPublisher<InstanceEvent> events = TestPublisher.create();

	private final EndpointDetector detector = mock(EndpointDetector.class);

	private EndpointDetectionTrigger trigger;

	@BeforeEach
	void setUp() {
		when(this.detector.detectEndpoints(any(InstanceId.class))).thenReturn(Mono.empty());
		this.trigger = new EndpointDetectionTrigger(this.detector, this.events.flux());
		this.trigger.start();
		await().until(this.events::wasSubscribed);
	}

	@Test
	void should_detect_on_status_changed() {
		// when status-change event is emitted
		this.events.next(
				new InstanceStatusChangedEvent(this.instance.getId(), this.instance.getVersion(), StatusInfo.ofDown()));
		// then should update
		verify(this.detector, times(1)).detectEndpoints(this.instance.getId());
	}

	@Test
	void should_detect_on_registration_updated() {
		// when status-change event is emitted
		this.events.next(new InstanceRegistrationUpdatedEvent(this.instance.getId(), this.instance.getVersion(),
				this.instance.getRegistration()));
		// then should update
		verify(this.detector, times(1)).detectEndpoints(this.instance.getId());
	}

	@Test
	void should_not_detect_on_non_relevant_event() {
		// when some non-status-change event is emitted
		this.events.next(new InstanceRegisteredEvent(this.instance.getId(), this.instance.getVersion(),
				this.instance.getRegistration()));
		// then should not update
		verify(this.detector, never()).detectEndpoints(this.instance.getId());
	}

	@Test
	void should_not_detect_on_trigger_stopped() {
		// when registered event is emitted but the trigger has been stopped
		this.trigger.stop();
		clearInvocations(this.detector);
		this.events.next(new InstanceRegisteredEvent(this.instance.getId(), this.instance.getVersion(),
				this.instance.getRegistration()));
		// then should not update
		verify(this.detector, never()).detectEndpoints(this.instance.getId());
	}

	@Test
	void should_retry_a_timeout_without_another_status_event() {
		InstanceId id = this.instance.getId();
		InstanceEvent event = new InstanceStatusChangedEvent(id, 1L, StatusInfo.ofUp());
		when(this.detector.detectEndpoints(id)).thenReturn(Mono.error(new TimeoutException())).thenReturn(Mono.empty());

		StepVerifier.withVirtualTime(() -> this.trigger.detectEndpoints(event))
			.then(() -> verify(this.detector).detectEndpoints(id))
			.thenAwait(Duration.ofSeconds(10))
			.verifyComplete();

		verify(this.detector, times(2)).detectEndpoints(id);
	}

	@Test
	void should_bound_retries_when_an_instance_stays_unreachable() {
		InstanceId id = this.instance.getId();
		InstanceEvent event = new InstanceStatusChangedEvent(id, 1L, StatusInfo.ofUp());
		when(this.detector.detectEndpoints(id)).thenReturn(Mono.error(new TimeoutException()));

		StepVerifier.withVirtualTime(() -> this.trigger.detectEndpoints(event))
			.thenAwait(Duration.ofMinutes(1))
			.verifyComplete();

		verify(this.detector, times(3)).detectEndpoints(id);
	}

	@Test
	void should_not_retry_non_transport_errors() {
		InstanceId id = this.instance.getId();
		InstanceEvent event = new InstanceStatusChangedEvent(id, 1L, StatusInfo.ofUp());
		when(this.detector.detectEndpoints(id)).thenReturn(Mono.error(new IllegalStateException()));

		StepVerifier.withVirtualTime(() -> this.trigger.detectEndpoints(event))
			.thenAwait(Duration.ofMinutes(1))
			.verifyComplete();

		verify(this.detector).detectEndpoints(id);
	}

	@Test
	void should_continue_detection_after_error() {
		// when status-change event is emitted and an error is emitted
		when(this.detector.detectEndpoints(any())).thenReturn(Mono.error(IllegalStateException::new))
			.thenReturn(Mono.empty());

		this.events.next(
				new InstanceStatusChangedEvent(this.instance.getId(), this.instance.getVersion(), StatusInfo.ofDown()));
		this.events
			.next(new InstanceStatusChangedEvent(this.instance.getId(), this.instance.getVersion(), StatusInfo.ofUp()));

		// then should update
		verify(this.detector, times(2)).detectEndpoints(this.instance.getId());
	}

}
