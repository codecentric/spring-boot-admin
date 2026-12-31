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

package de.codecentric.boot.admin.server.domain.entities;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import reactor.core.Disposable;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.test.StepVerifier;
import reactor.test.publisher.TestPublisher;

import de.codecentric.boot.admin.server.domain.events.InstanceEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceRegisteredEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceStatusChangedEvent;
import de.codecentric.boot.admin.server.domain.values.InstanceId;
import de.codecentric.boot.admin.server.domain.values.Registration;
import de.codecentric.boot.admin.server.domain.values.StatusInfo;
import de.codecentric.boot.admin.server.eventstore.InMemoryEventStore;
import de.codecentric.boot.admin.server.eventstore.InstanceEventStore;
import de.codecentric.boot.admin.server.eventstore.OptimisticLockingException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class SnapshottingInstanceRepositoryTest extends AbstractInstanceRepositoryTest {

	private final Instance instance = Instance.create(InstanceId.of("app-1"))
		.register(Registration.create("app", "https://health").build());

	private final InMemoryEventStore eventStore = spy(new InMemoryEventStore());

	private SnapshottingInstanceRepository repository;

	@BeforeEach
	void setUp() {
		this.repository = new SnapshottingInstanceRepository(this.eventStore);
		this.repository.start();
		super.setUp(this.repository);
	}

	@AfterEach
	void tearDown() {
		this.repository.stop();
	}

	@Test
	void should_restore_snapshots_and_subscribe_to_live_events_for_large_histories() {
		this.repository.stop();
		int instanceCount = 1024;
		when(this.eventStore.findAll()).thenReturn(Flux.range(0, instanceCount)
			.map((i) -> new InstanceRegisteredEvent(InstanceId.of("restored-" + i), 0L,
					this.instance.getRegistration())));

		this.repository.start();

		StepVerifier.create(this.repository.findAll()).expectNextCount(instanceCount).verifyComplete();
		StepVerifier.create(this.repository.findByName("app")).expectNextCount(instanceCount).verifyComplete();
		StepVerifier.create(this.repository.save(this.instance)).expectNext(this.instance).verifyComplete();
		StepVerifier.create(this.repository.find(this.instance.getId())).expectNext(this.instance).verifyComplete();
	}

	@Test
	void should_find_replicas_without_scanning_other_applications() {
		Instance replica = Instance.create(InstanceId.of("app-2")).register(this.instance.getRegistration());
		SnapshottingInstanceRepository snapshots = spy(this.repository);
		Flux<Instance> byName = snapshots.findByName("app");
		StepVerifier.create(byName).verifyComplete();
		StepVerifier.create(this.repository.save(this.instance).then(this.repository.save(replica)))
			.expectNextCount(1)
			.verifyComplete();

		StepVerifier.create(byName.collectList())
			.assertNext((instances) -> assertThat(instances).containsExactlyInAnyOrder(this.instance, replica))
			.verifyComplete();
		verify(snapshots, never()).findAll();

		Instance down = this.instance.clearUnsavedEvents().withStatusInfo(StatusInfo.ofDown());
		StepVerifier.create(this.repository.save(down)).expectNextCount(1).verifyComplete();

		Instance moved = replica.clearUnsavedEvents().register(Registration.create("other", "https://health").build());
		StepVerifier.create(this.repository.save(moved)).expectNextCount(1).verifyComplete();
		StepVerifier.create(byName).expectNext(down).verifyComplete();
		StepVerifier.create(snapshots.findByName("other")).expectNext(moved).verifyComplete();

		StepVerifier.create(this.repository.save(down.clearUnsavedEvents().deregister()))
			.expectNextCount(1)
			.verifyComplete();
		StepVerifier.create(byName).verifyComplete();
	}

	@Test
	void should_return_instance_from_cache() {
		// given
		StepVerifier.create(this.repository.save(this.instance)).expectNext(this.instance).verifyComplete();
		// when
		reset(this.eventStore);
		StepVerifier.create(this.repository.find(this.instance.getId())).expectNext(this.instance).verifyComplete();
		// then
		verify(this.eventStore, never()).find(any());
	}

	@Test
	void should_return_all_instances_from_cache() {
		// given
		StepVerifier.create(this.repository.save(this.instance)).expectNext(this.instance).verifyComplete();
		// when
		reset(this.eventStore);
		StepVerifier.create(this.repository.findAll()).expectNext(this.instance).verifyComplete();
		// then
		verify(this.eventStore, never()).findAll();
	}

	@Test
	void should_update_cache_after_error() {
		// given
		this.repository.stop();
		when(this.eventStore.findAll()).thenReturn(
				Flux.just(new InstanceRegisteredEvent(InstanceId.of("broken"), 0L, this.instance.getRegistration()),
						new InstanceRegisteredEvent(InstanceId.of("broken"), 0L, this.instance.getRegistration()),
						new InstanceRegisteredEvent(this.instance.getId(), 0L, this.instance.getRegistration()),
						new InstanceRegisteredEvent(InstanceId.of("broken"), 1L, this.instance.getRegistration())));
		// when
		this.repository.start();
		// then
		reset(this.eventStore);
		StepVerifier.create(this.repository.find(this.instance.getId())).expectNext(this.instance).verifyComplete();
		StepVerifier.create(this.repository.find(InstanceId.of("broken")))
			.assertNext((i) -> assertThat(i.getVersion()).isEqualTo(1L))
			.verifyComplete();
	}

	@Test
	void should_replay_initial_events_in_version_order() {
		this.repository.stop();
		InstanceId id = InstanceId.of("clock-skewed");
		Instant now = Instant.now();
		Registration registration = Registration.create("app", "https://health").build();
		when(this.eventStore.findAll())
			.thenReturn(Flux.just(new InstanceStatusChangedEvent(id, 1L, now.minusSeconds(30), StatusInfo.ofDown()),
					new InstanceRegisteredEvent(id, 0L, now, registration)));

		this.repository.start();

		StepVerifier.create(this.repository.find(id)).assertNext((instance) -> {
			assertThat(instance.isRegistered()).isTrue();
			assertThat(instance.getStatusInfo().getStatus()).isEqualTo(StatusInfo.STATUS_DOWN);
		}).verifyComplete();
	}

	@Test
	void should_not_miss_events_published_during_initial_replay() {
		this.repository.stop();
		StepVerifier.create(this.eventStore.append(this.instance.getUnsavedEvents())).verifyComplete();
		Flux<InstanceEvent> initialEvents = this.eventStore.findAll();
		InstanceEvent statusUpdate = new InstanceStatusChangedEvent(this.instance.getId(), 1L, StatusInfo.ofUp());
		when(this.eventStore.findAll()).thenReturn(initialEvents.collectList()
			.flatMapMany(
					(events) -> this.eventStore.append(List.of(statusUpdate)).thenMany(Flux.fromIterable(events))));

		startWithExistingEventConsumer(statusUpdate);

		StepVerifier.create(this.repository.find(this.instance.getId())).assertNext((instance) -> {
			assertThat(instance.isRegistered()).isTrue();
			assertThat(instance.getStatusInfo().getStatus()).isEqualTo(StatusInfo.STATUS_UP);
		}).verifyComplete();
	}

	@Test
	void should_capture_live_updates_before_reading_initial_history() {
		this.repository.stop();
		StepVerifier.create(this.eventStore.append(this.instance.getUnsavedEvents())).verifyComplete();
		Flux<InstanceEvent> initialEvents = this.eventStore.findAll();
		InstanceEvent statusUpdate = new InstanceStatusChangedEvent(this.instance.getId(), 1L, StatusInfo.ofUp());
		when(this.eventStore.findAll()).thenAnswer((invocation) -> {
			List<InstanceEvent> history = initialEvents.collectList().block();
			this.eventStore.append(List.of(statusUpdate)).block();
			return Flux.fromIterable(history);
		});

		startWithExistingEventConsumer(statusUpdate);

		StepVerifier.create(this.repository.find(this.instance.getId())).assertNext((instance) -> {
			assertThat(instance.isRegistered()).isTrue();
			assertThat(instance.getStatusInfo().getStatus()).isEqualTo(StatusInfo.STATUS_UP);
		}).verifyComplete();
	}

	private void startWithExistingEventConsumer(InstanceEvent update) {
		List<InstanceEvent> publishedEvents = new ArrayList<>();
		Disposable consumer = Flux.from(this.eventStore).subscribe(publishedEvents::add);
		try {
			this.repository.start();
			assertThat(publishedEvents).contains(update);
		}
		finally {
			consumer.dispose();
		}
	}

	@Test
	void should_dispose_live_subscription_when_stopped_during_initial_replay() {
		TestPublisher<InstanceEvent> liveEvents = TestPublisher.create();
		InstanceEventStore store = mock(InstanceEventStore.class);
		when(store.findAll()).thenReturn(Flux.never());
		doAnswer((invocation) -> {
			liveEvents.subscribe(invocation.getArgument(0));
			return null;
		}).when(store).subscribe(any());
		SnapshottingInstanceRepository repository = new SnapshottingInstanceRepository(store);

		try {
			repository.start();
			liveEvents.assertSubscribers(1);
			repository.stop();
			liveEvents.assertNoSubscribers();
			repository.start();
			liveEvents.assertSubscribers(1);
		}
		finally {
			repository.stop();
		}
	}

	@Test
	void should_return_outdated_instance_not_present_in_cache() {
		this.repository.stop();
		// given
		StepVerifier.create(this.repository.save(this.instance)).expectNext(this.instance).verifyComplete();
		StepVerifier.create(this.repository.save(this.instance)).verifyError(OptimisticLockingException.class);
		// when
		StepVerifier.create(this.repository.find(this.instance.getId())).expectNext(this.instance).verifyComplete();
		StepVerifier.create(this.repository.findByName("app")).expectNext(this.instance).verifyComplete();
	}

	@Test
	void should_refresh_snapshots_eagerly_on_optimistic_locking_exception() {
		// given
		StepVerifier.create(this.repository.save(this.instance)).expectNextCount(1L).verifyComplete();
		this.repository.stop();
		StepVerifier
			.create(this.repository.save(this.instance.clearUnsavedEvents().withStatusInfo(StatusInfo.ofDown())))
			.expectNextCount(1L)
			.verifyComplete();
		// when
		StepVerifier
			.create(this.repository.computeIfPresent(this.instance.getId(),
					(id, i) -> Mono.just(i.withStatusInfo(StatusInfo.ofUp()))))
			.expectNextCount(1L)
			.verifyComplete();
	}

}
