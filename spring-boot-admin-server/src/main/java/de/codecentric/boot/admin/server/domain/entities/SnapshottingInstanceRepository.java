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

import java.util.Comparator;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.Function;

import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import reactor.core.Disposable;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.publisher.Sinks;

import de.codecentric.boot.admin.server.domain.events.InstanceEvent;
import de.codecentric.boot.admin.server.domain.values.InstanceId;
import de.codecentric.boot.admin.server.eventstore.InstanceEventStore;
import de.codecentric.boot.admin.server.eventstore.OptimisticLockingException;

/**
 * InstanceRepository storing instances using an event log.
 *
 * @author Johannes Edmeier
 */
public class SnapshottingInstanceRepository extends EventsourcingInstanceRepository {

	private static final Logger log = LoggerFactory.getLogger(SnapshottingInstanceRepository.class);

	private static final Comparator<InstanceEvent> byVersion = Comparator.comparingLong(InstanceEvent::getVersion);

	private final ConcurrentMap<InstanceId, Instance> snapshots = new ConcurrentHashMap<>();

	private final ConcurrentMap<String, Set<InstanceId>> instancesByName = new ConcurrentHashMap<>();

	private final Set<InstanceId> outdatedSnapshots = ConcurrentHashMap.newKeySet();

	private final InstanceEventStore eventStore;

	@Nullable private Disposable subscription;

	public SnapshottingInstanceRepository(InstanceEventStore eventStore) {
		super(eventStore);
		this.eventStore = eventStore;
	}

	@Override
	public Flux<Instance> findAll() {
		return Mono.fromSupplier(this.snapshots::values).flatMapIterable(Function.identity());
	}

	@Override
	public Flux<Instance> findByName(String name) {
		return Flux.defer(() -> Flux.fromIterable(this.instancesByName.getOrDefault(name, Set.of())))
			.mapNotNull(this.snapshots::get)
			// An instance can move or deregister while the result is being consumed.
			.filter((instance) -> instance.isRegistered() && name.equals(instance.getRegistration().getName()));
	}

	@Override
	public Mono<Instance> find(InstanceId id) {
		return Mono.defer(() -> {
			if (!this.outdatedSnapshots.contains(id)) {
				return Mono.justOrEmpty(this.snapshots.get(id));
			}
			else {
				return rehydrateSnapshot(id).doOnSuccess((v) -> this.outdatedSnapshots.remove(v.getId()));
			}
		});
	}

	@Override
	public Mono<Instance> save(Instance instance) {
		return super.save(instance).doOnError(OptimisticLockingException.class,
				(e) -> this.outdatedSnapshots.add(instance.getId()));
	}

	public void start() {
		// Start capturing live events before reading history and apply them after replay.
		Sinks.Many<InstanceEvent> liveEvents = Sinks.many().unicast().onBackpressureBuffer();
		Disposable liveSubscription = Flux.from(this.eventStore)
			.subscribe(liveEvents::tryEmitNext, liveEvents::tryEmitError, liveEvents::tryEmitComplete);
		Flux<InstanceEvent> initialEvents = Flux.defer(this.eventStore::findAll)
			.groupBy(InstanceEvent::getInstance)
			// Each group waits for the entire history before emitting its sorted events.
			.flatMap((events) -> events.sort(byVersion), Integer.MAX_VALUE);
		this.subscription = initialEvents.concatWith(liveEvents.asFlux())
			.doFinally((signal) -> liveSubscription.dispose())
			.subscribe(this::updateSnapshot);
	}

	public void stop() {
		if (this.subscription != null) {
			this.subscription.dispose();
			this.subscription = null;
		}
	}

	protected Mono<Instance> rehydrateSnapshot(InstanceId id) {
		return super.find(id).map((instance) -> this.snapshots.compute(id, (key, snapshot) -> {
			// check if the loaded version hasn't been already outdated by a snapshot
			if (snapshot == null || instance.getVersion() >= snapshot.getVersion()) {
				updateNameIndex(snapshot, instance);
				return instance;
			}
			else {
				return snapshot;
			}
		}));
	}

	// Called inside snapshots.compute so updates for the same id stay ordered.
	private void updateNameIndex(@Nullable Instance previous, Instance current) {
		String oldName = (previous != null && previous.isRegistered()) ? previous.getRegistration().getName() : null;
		String newName = current.isRegistered() ? current.getRegistration().getName() : null;
		if (Objects.equals(oldName, newName)) {
			return;
		}
		if (oldName != null) {
			this.instancesByName.computeIfPresent(oldName, (name, ids) -> {
				ids.remove(current.getId());
				return ids.isEmpty() ? null : ids;
			});
		}
		if (newName != null) {
			this.instancesByName.compute(newName, (name, ids) -> {
				Set<InstanceId> members = (ids != null) ? ids : ConcurrentHashMap.newKeySet();
				members.add(current.getId());
				return members;
			});
		}
	}

	protected void updateSnapshot(InstanceEvent event) {
		try {
			this.snapshots.compute(event.getInstance(), (key, old) -> {
				Instance instance = (old != null) ? old : Instance.create(key);
				if (event.getVersion() > instance.getVersion()) {
					Instance updated = instance.apply(event);
					updateNameIndex(instance, updated);
					return updated;
				}
				return instance;
			});
		}
		catch (Exception ex) {
			log.warn("Error while updating the snapshot with event {}", event, ex);
		}
	}

}
