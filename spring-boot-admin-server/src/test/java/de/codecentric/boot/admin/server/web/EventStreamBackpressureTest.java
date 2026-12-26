/*
 * Copyright 2014-2026 the original author or authors.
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

package de.codecentric.boot.admin.server.web;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;
import java.util.stream.Stream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.reactivestreams.Subscription;
import org.springframework.context.ApplicationEventPublisher;
import reactor.core.Exceptions;
import reactor.core.publisher.BaseSubscriber;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.test.StepVerifier;

import de.codecentric.boot.admin.server.domain.entities.Instance;
import de.codecentric.boot.admin.server.domain.events.InstanceDeregisteredEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceEvent;
import de.codecentric.boot.admin.server.domain.values.InstanceId;
import de.codecentric.boot.admin.server.domain.values.Registration;
import de.codecentric.boot.admin.server.eventstore.InMemoryEventStore;
import de.codecentric.boot.admin.server.eventstore.InstanceEventPublisher;
import de.codecentric.boot.admin.server.services.ApplicationRegistry;
import de.codecentric.boot.admin.server.services.HealthGroupsCache;
import de.codecentric.boot.admin.server.services.InstanceRegistry;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class EventStreamBackpressureTest {

	private static final InstanceId ID = InstanceId.of("id");

	private static final Duration TIMEOUT = Duration.ofSeconds(10);

	private static final int MORE_THAN_BUFFERED = InstanceEventPublisher.SLOW_SUBSCRIBER_BUFFER_SIZE + 1_000;

	private TestEventStore eventStore;

	private ApplicationsController applicationsController;

	private InstancesController instancesController;

	private long version = 0L;

	@BeforeEach
	void setUp() {
		this.eventStore = new TestEventStore();
		Instance instance = Instance.create(ID).register(Registration.create("app", "http://localhost/health").build());
		InstanceRegistry registry = mock(InstanceRegistry.class);
		when(registry.getInstance(ID)).thenReturn(Mono.just(instance));
		when(registry.getInstances("app")).thenReturn(Flux.just(instance));

		this.applicationsController = new ApplicationsController(new ApplicationRegistry(registry, this.eventStore),
				mock(ApplicationEventPublisher.class));
		this.instancesController = new InstancesController(registry, this.eventStore, mock(HealthGroupsCache.class));
	}

	static Stream<Arguments> streams() {
		return Stream.of(stream("applications", (test) -> test.applicationsController.applicationsStream()),
				stream("instance events", (test) -> test.instancesController.eventStream()),
				stream("single instance", (test) -> test.instancesController.instanceStream(ID.getValue())));
	}

	private static Arguments stream(String name, Function<EventStreamBackpressureTest, Flux<?>> stream) {
		return Arguments.argumentSet(name, stream);
	}

	@ParameterizedTest
	@MethodSource("streams")
	void should_not_stall_other_subscribers_when_client_stops_reading(
			Function<EventStreamBackpressureTest, Flux<?>> stream) {
		List<InstanceEvent> received = new ArrayList<>();
		Flux.from(this.eventStore).subscribe(received::add);
		StalledClient client = new StalledClient();
		stream.apply(this).subscribe(client);

		publishEvents(MORE_THAN_BUFFERED);

		assertThat(received).hasSize(MORE_THAN_BUFFERED);
		client.cancel();
	}

	@ParameterizedTest
	@MethodSource("streams")
	void should_disconnect_client_which_falls_too_far_behind(Function<EventStreamBackpressureTest, Flux<?>> stream) {
		StepVerifier.create(stream.apply(this), 0)
			.then(() -> publishEvents(MORE_THAN_BUFFERED))
			.thenRequest(Long.MAX_VALUE)
			.thenConsumeWhile((event) -> true)
			.expectErrorMatches(Exceptions::isOverflow)
			.verify(TIMEOUT);
	}

	@ParameterizedTest
	@MethodSource("streams")
	void should_deliver_buffered_events_when_client_catches_up(Function<EventStreamBackpressureTest, Flux<?>> stream) {
		int count = InstanceEventPublisher.SLOW_SUBSCRIBER_BUFFER_SIZE / 2;

		StepVerifier.create(stream.apply(this), 0)
			.then(() -> publishEvents(count))
			.thenRequest(Long.MAX_VALUE)
			.expectNextCount(count)
			.thenCancel()
			.verify(TIMEOUT);
	}

	private void publishEvents(int count) {
		for (int i = 0; i < count; i++) {
			this.eventStore.publish(List.of(new InstanceDeregisteredEvent(ID, this.version++)));
		}
	}

	private static final class TestEventStore extends InMemoryEventStore {

		@Override
		protected void publish(List<InstanceEvent> events) {
			// widens the visibility, so that events can be emitted without storing them
			super.publish(events);
		}

	}

	private static final class StalledClient extends BaseSubscriber<Object> {

		@Override
		protected void hookOnSubscribe(Subscription subscription) {
			// never requests anything, like a connection whose peer stopped reading
		}

	}

}
