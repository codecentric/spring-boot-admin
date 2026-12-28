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

package de.codecentric.boot.admin.server.eventstore;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.LongStream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;
import reactor.test.StepVerifier;
import reactor.test.StepVerifier.Step;

import de.codecentric.boot.admin.server.domain.entities.EventsourcingInstanceRepository;
import de.codecentric.boot.admin.server.domain.events.InstanceDeregisteredEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceInfoChangedEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceRegisteredEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceStatusChangedEvent;
import de.codecentric.boot.admin.server.domain.values.Info;
import de.codecentric.boot.admin.server.domain.values.InstanceId;
import de.codecentric.boot.admin.server.domain.values.Registration;
import de.codecentric.boot.admin.server.domain.values.StatusInfo;

import static java.util.Arrays.asList;
import static java.util.Collections.singletonList;
import static org.assertj.core.api.Assertions.assertThat;

public abstract class AbstractEventStoreTest {

	private static final Logger log = LoggerFactory.getLogger(AbstractEventStoreTest.class);

	private final InstanceId id = InstanceId.of("id");

	private final Registration registration = Registration.create("foo", "https://health")
		.metadata("test", "dummy")
		.build();

	protected abstract InstanceEventStore createStore(int maxLogSizePerAggregate, boolean pruneInfoUpdatedEvents);

	protected InstanceEventStore createStore(int maxLogSizePerAggregate) {
		return createStore(maxLogSizePerAggregate, false);
	}

	protected abstract void shutdownStore();

	@AfterEach
	void tearDown() {
		this.shutdownStore();
	}

	@Test
	public void should_store_events() {
		InstanceEventStore store = createStore(100);
		StepVerifier.create(store.findAll()).verifyComplete();

		Instant now = Instant.now();
		InstanceEvent event1 = new InstanceRegisteredEvent(id, 0L, now, registration);
		InstanceEvent eventOther = new InstanceRegisteredEvent(InstanceId.of("other"), 0L, now.plusMillis(10),
				registration);
		InstanceEvent event2 = new InstanceDeregisteredEvent(id, 1L, now.plusMillis(20));

		StepVerifier.create(store)
			.expectSubscription()
			.then(() -> StepVerifier.create(store.append(singletonList(event1))).verifyComplete())
			.expectNext(event1)
			.then(() -> StepVerifier.create(store.append(singletonList(eventOther))).verifyComplete())
			.expectNext(eventOther)
			.then(() -> StepVerifier.create(store.append(singletonList(event2))).verifyComplete())
			.expectNext(event2)
			.thenCancel()
			.verify();

		StepVerifier.create(store.find(id)).expectNext(event1, event2).verifyComplete();
		StepVerifier.create(store.find(InstanceId.of("-"))).verifyComplete();
		StepVerifier.create(store.findAll()).expectNext(event1, eventOther, event2).verifyComplete();
	}

	@Test
	public void should_shorten_log_on_exceeded_capacity() {
		InstanceEventStore store = createStore(4);

		InstanceEvent event1 = new InstanceRegisteredEvent(id, 0L, registration);
		// It will be dropped since there is a newer info event
		InstanceEvent event2 = new InstanceInfoChangedEvent(id, 1L, Info.empty());
		// It will be dropped since there is a newer status event with status DOWN
		InstanceEvent event3 = new InstanceStatusChangedEvent(id, 3L, StatusInfo.ofDown());
		InstanceEvent event4 = new InstanceStatusChangedEvent(id, 4L, StatusInfo.ofUp());
		InstanceEvent event5 = new InstanceInfoChangedEvent(id, 5L, Info.empty());
		InstanceEvent event6 = new InstanceStatusChangedEvent(id, 6L, StatusInfo.ofDown());

		StepVerifier.create(store.append(asList(event1, event2, event3, event4, event5, event6))).verifyComplete();

		StepVerifier.create(store.findAll()).expectNext(event1, event4, event5, event6).verifyComplete();
	}

	@Test
	void should_preserve_the_start_of_the_current_status_across_compactions() {
		InstanceEventStore store = createStore(4);
		Instant start = Instant.parse("2025-01-01T00:00:00Z");
		StepVerifier
			.create(store.append(List.of(new InstanceRegisteredEvent(id, 0L, start.minusSeconds(30), registration),
					new InstanceStatusChangedEvent(id, 1L, start.minusSeconds(20), StatusInfo.ofDown()),
					new InstanceStatusChangedEvent(id, 2L, start.minusSeconds(10), StatusInfo.ofUp()),
					new InstanceStatusChangedEvent(id, 3L, start, StatusInfo.ofDown()),
					new InstanceInfoChangedEvent(id, 4L, start.plusSeconds(5), Info.empty()))))
			.verifyComplete();

		StatusInfo latest = StatusInfo.ofDown(Map.of("error", "timeout"));
		StepVerifier.create(store.append(List.of(
				new InstanceStatusChangedEvent(id, 5L, start.plusSeconds(10),
						StatusInfo.ofDown(Map.of("error", "unavailable"))),
				new InstanceStatusChangedEvent(id, 6L, start.plusSeconds(20), latest))))
			.verifyComplete();

		StepVerifier.create(new EventsourcingInstanceRepository(store).find(id)).assertNext((instance) -> {
			assertThat(instance.getStatusTimestamp()).isEqualTo(start);
			assertThat(instance.getStatusInfo()).isEqualTo(latest);
			assertThat(instance.getVersion()).isEqualTo(6L);
		}).verifyComplete();
		StepVerifier.create(store.find(id).ofType(InstanceStatusChangedEvent.class).map(InstanceEvent::getVersion))
			.expectNext(2L, 3L, 6L)
			.verifyComplete();
	}

	@Test
	void should_not_carry_a_status_timestamp_across_registrations() {
		InstanceEventStore store = createStore(4);
		Instant restart = Instant.parse("2025-01-01T00:00:00Z");
		StepVerifier
			.create(store.append(List.of(new InstanceRegisteredEvent(id, 0L, restart.minusSeconds(40), registration),
					new InstanceStatusChangedEvent(id, 1L, restart.minusSeconds(30), StatusInfo.ofUp()),
					new InstanceDeregisteredEvent(id, 2L, restart.minusSeconds(20)),
					new InstanceRegisteredEvent(id, 3L, restart.minusSeconds(10), registration),
					new InstanceStatusChangedEvent(id, 4L, restart, StatusInfo.ofUp()), new InstanceStatusChangedEvent(
							id, 5L, restart.plusSeconds(10), StatusInfo.ofUp(Map.of("requests", 42))))))
			.verifyComplete();

		StepVerifier.create(new EventsourcingInstanceRepository(store).find(id))
			.assertNext((instance) -> assertThat(instance.getStatusTimestamp()).isEqualTo(restart))
			.verifyComplete();
	}

	@Test
	public void should_throw_optimistic_locking_exception() {
		InstanceEvent event0 = new InstanceRegisteredEvent(id, 0L, registration);
		InstanceEvent event1 = new InstanceStatusChangedEvent(id, 1L, StatusInfo.ofDown());
		InstanceEvent event1b = new InstanceDeregisteredEvent(id, 1L);

		InstanceEventStore store = createStore(100);
		StepVerifier.create(store.append(asList(event0, event1))).verifyComplete();

		StepVerifier.create(store.append(singletonList(event1b))).verifyError(OptimisticLockingException.class);
	}

	@Test
	public void concurrent_read_writes() {
		InstanceId instanceId = InstanceId.of("a");
		InstanceEventStore store = createStore(500);

		Function<Integer, InstanceEvent> eventFactory = (i) -> new InstanceDeregisteredEvent(instanceId, i);
		Flux<Void> eventGenerator = Flux.range(0, 500)
			.map(eventFactory)
			.buffer(2)
			.flatMap((events) -> store.append(events).onErrorResume(OptimisticLockingException.class, (ex) -> {
				log.info("skipped {}", ex.getMessage());
				return Mono.empty();
			}).delayElement(Duration.ofMillis(5L)));

		StepVerifier
			.create(eventGenerator.subscribeOn(Schedulers.newSingle("a"))
				.mergeWith(eventGenerator.subscribeOn(Schedulers.newSingle("a")))
				.mergeWith(eventGenerator.subscribeOn(Schedulers.newSingle("a")))
				.mergeWith(eventGenerator.subscribeOn(Schedulers.newSingle("a")))
				.then())
			.verifyComplete();

		List<Long> versions = store.find(instanceId).map(InstanceEvent::getVersion).collectList().block();
		List<Long> expected = LongStream.range(0, 500).boxed().toList();
		assertThat(versions).containsExactlyElementsOf(expected);
	}

	@ParameterizedTest
	@ValueSource(booleans = { true, false })
	public void should_prune_info_updated_events_if_enabled(boolean enabled) {
		InstanceEventStore store = createStore(100, enabled);
		InstanceId id = InstanceId.of("id");
		Registration registration = Registration.create("foo", "https://health").build();

		InstanceEvent event1 = new InstanceRegisteredEvent(id, 0L, registration);
		InstanceEvent event2 = new InstanceInfoChangedEvent(id, 1L, Info.empty());
		InstanceEvent event3 = new InstanceInfoChangedEvent(id, 2L, Info.empty());
		InstanceEvent event4 = new InstanceInfoChangedEvent(id, 3L, Info.empty());

		StepVerifier.create(store.append(List.of(event1, event2, event3, event4))).verifyComplete();

		Step<InstanceEvent> step = StepVerifier.create(store.findAll());
		if (enabled) {
			step = step.expectNext(event1, event4);
		}
		else {
			step = step.expectNext(event1, event2, event3, event4);
		}
		step.verifyComplete();
	}

}
