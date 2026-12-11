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

import org.jspecify.annotations.Nullable;
import org.reactivestreams.Publisher;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.convert.DurationStyle;
import org.springframework.util.StringUtils;
import reactor.core.Disposable;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

import de.codecentric.boot.admin.server.domain.entities.Instance;
import de.codecentric.boot.admin.server.domain.events.InstanceDeregisteredEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceRegisteredEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceRegistrationUpdatedEvent;
import de.codecentric.boot.admin.server.domain.values.InstanceId;
import de.codecentric.boot.admin.server.domain.values.Registration;

import static de.codecentric.boot.admin.server.utils.concurrency.ConcurrencyUtils.halfCpus;

public class StatusUpdateTrigger extends AbstractEventHandler<InstanceEvent> {

	/**
	 * Metadata key to override the global status interval for a single instance.
	 */
	public static final String STATUS_INTERVAL_METADATA_KEY = "status-interval";

	private static final Logger log = LoggerFactory.getLogger(StatusUpdateTrigger.class);

	private final StatusUpdater statusUpdater;

	private final IntervalCheck intervalCheck;

	private final Publisher<Instance> existingInstances;

	@Nullable private Disposable startupSubscription;

	public StatusUpdateTrigger(StatusUpdater statusUpdater, Publisher<InstanceEvent> publisher, Duration updateInterval,
			Duration statusLifetime, Duration maxBackoff) {
		this(statusUpdater, publisher, updateInterval, statusLifetime, maxBackoff, Flux.empty());
	}

	public StatusUpdateTrigger(StatusUpdater statusUpdater, Publisher<InstanceEvent> publisher, Duration updateInterval,
			Duration statusLifetime, Duration maxBackoff, Publisher<InstanceId> existingInstanceIds) {
		// without registrations the existing instances use the global status interval
		this(statusUpdater, publisher, Flux.from(existingInstanceIds).map(Instance::create), updateInterval,
				statusLifetime, maxBackoff);
	}

	public StatusUpdateTrigger(StatusUpdater statusUpdater, Publisher<InstanceEvent> publisher,
			Publisher<Instance> existingInstances, Duration updateInterval, Duration statusLifetime,
			Duration maxBackoff) {
		super(publisher, InstanceEvent.class);
		this.statusUpdater = statusUpdater;
		this.intervalCheck = new IntervalCheck("status", this::updateStatus, updateInterval, statusLifetime,
				maxBackoff);
		this.existingInstances = existingInstances;
	}

	@Override
	protected Publisher<Void> handle(Flux<InstanceEvent> publisher) {
		return publisher.doOnNext((event) -> {
			if (event instanceof InstanceDeregisteredEvent) {
				this.intervalCheck.stopChecking(event.getInstance());
			}
		}).flatMap((event) -> {
			if (event instanceof InstanceRegisteredEvent registered) {
				return startChecking(event.getInstance(), registered.getRegistration());
			}
			if (event instanceof InstanceRegistrationUpdatedEvent updated) {
				return startChecking(event.getInstance(), updated.getRegistration());
			}
			return Mono.empty();
		});
	}

	private Mono<Void> startChecking(InstanceId instanceId, @Nullable Registration registration) {
		this.intervalCheck.setInstanceInterval(instanceId, getStatusInterval(instanceId, registration));
		return this.intervalCheck.checkNow(instanceId);
	}

	@Nullable private Duration getStatusInterval(InstanceId instanceId, @Nullable Registration registration) {
		String value = (registration != null) ? registration.getMetadata().get(STATUS_INTERVAL_METADATA_KEY) : null;
		if (!StringUtils.hasText(value)) {
			return null;
		}
		try {
			Duration interval = DurationStyle.detectAndParse(value.trim());
			if (!interval.isNegative() && !interval.isZero()) {
				return interval;
			}
		}
		catch (IllegalArgumentException ex) {
			// handled below
		}
		log.warn("Invalid {} '{}' for instance {}, falling back to the global status interval",
				STATUS_INTERVAL_METADATA_KEY, value, instanceId);
		return null;
	}

	protected Mono<Void> updateStatus(InstanceId instanceId) {
		Duration timeout = min(this.intervalCheck.getInterval(), this.intervalCheck.getInterval(instanceId));
		return this.statusUpdater.timeout(timeout).updateStatus(instanceId).onErrorResume((e) -> {
			log.warn("Unexpected error while updating status for {}", instanceId, e);
			return Mono.empty();
		}).doFinally((s) -> this.intervalCheck.markAsCheckedIfTracked(instanceId));
	}

	@Override
	public void start() {
		super.start();
		this.intervalCheck.start();
		this.startupSubscription = Flux.from(this.existingInstances)
			.flatMap((instance) -> startChecking(instance.getId(),
					instance.isRegistered() ? instance.getRegistration() : null), halfCpus())
			.subscribe(null, (ex) -> log.warn("Unexpected error during startup status update", ex));
	}

	@Override
	public void stop() {
		if (this.startupSubscription != null) {
			this.startupSubscription.dispose();
			this.startupSubscription = null;
		}
		super.stop();
		this.intervalCheck.stop();
	}

	public void setInterval(Duration updateInterval) {
		this.intervalCheck.setInterval(updateInterval);
	}

	public void setLifetime(Duration statusLifetime) {
		this.intervalCheck.setMinRetention(statusLifetime);
	}

	private static Duration min(Duration a, Duration b) {
		return (a.compareTo(b) <= 0) ? a : b;
	}

}
