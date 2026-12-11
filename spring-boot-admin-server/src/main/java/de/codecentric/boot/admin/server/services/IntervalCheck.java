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
import java.time.Instant;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.logging.Level;

import lombok.Getter;
import lombok.NonNull;
import lombok.Setter;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.reactivestreams.Publisher;
import reactor.core.Disposable;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;
import reactor.core.scheduler.Schedulers;
import reactor.util.retry.Retry;

import de.codecentric.boot.admin.server.domain.values.InstanceId;

/**
 * Calls the checkFn for all instances in the given time, but not before the given
 * retention time has passed. The instances which will be checked have to be registered
 * via `markAsChecked`. Instances with an interval set via `setInstanceInterval` are
 * checked on their own schedule instead.
 *
 * @author Johannes Edmeier
 */
@Slf4j
public class IntervalCheck {

	private final String name;

	private final Map<InstanceId, Instant> lastChecked = new ConcurrentHashMap<>();

	private final Set<InstanceId> checksInProgress = ConcurrentHashMap.newKeySet();

	private final Function<InstanceId, Mono<Void>> checkFn;

	private final Map<InstanceId, Duration> instanceIntervals = new ConcurrentHashMap<>();

	private final Map<InstanceId, Disposable> instanceSubscriptions = new ConcurrentHashMap<>();

	@Setter
	private Duration maxBackoff;

	@Getter
	@Setter
	private Duration interval;

	@Setter
	private Duration minRetention;

	@Nullable private Disposable subscription;

	@Nullable private Scheduler scheduler;

	@Setter
	@NonNull
	private Consumer<Throwable> retryConsumer;

	public IntervalCheck(String name, Function<InstanceId, Mono<Void>> checkFn, Duration interval,
			Duration minRetention, Duration maxBackoff) {
		this.name = name;
		this.retryConsumer = (Throwable throwable) -> log.warn("Unexpected error in {}-check", this.name, throwable);
		this.checkFn = checkFn;
		this.interval = interval;
		this.minRetention = minRetention;
		this.maxBackoff = maxBackoff;
	}

	public void start() {
		this.scheduler = Schedulers.newSingle(this.name + "-check");
		this.subscription = Flux.interval(this.interval)
			// ensure the most recent interval tick is always processed, preventing
			// lost checks under overload.
			.onBackpressureLatest()
			.doOnSubscribe((s) -> log.debug("Scheduled {}-check every {}", this.name, this.interval))
			.log(log.getName(), Level.FINEST) //
			.subscribeOn(this.scheduler) //
			// Allow concurrent check cycles if previous is slow
			.flatMap((i) -> this.checkAllInstances(), Math.max(1, Runtime.getRuntime().availableProcessors() / 2))
			.retryWhen(createRetrySpec())
			.subscribe(null, (Throwable error) -> log.error("Unexpected error in {}-check", this.name, error));
		this.instanceIntervals.forEach(this::scheduleInstanceCheck);
	}

	/**
	 * Checks the instance every given interval instead of the global interval.
	 * @param instanceId the instance to check
	 * @param instanceInterval the interval for this instance or {@code null} to use the
	 * global interval again
	 */
	public void setInstanceInterval(InstanceId instanceId, @Nullable Duration instanceInterval) {
		Duration previous = (instanceInterval != null) ? this.instanceIntervals.put(instanceId, instanceInterval)
				: this.instanceIntervals.remove(instanceId);
		if (Objects.equals(previous, instanceInterval)) {
			return;
		}
		cancelInstanceCheck(instanceId);
		if (instanceInterval != null && this.scheduler != null) {
			scheduleInstanceCheck(instanceId, instanceInterval);
		}
	}

	/**
	 * Returns the interval the instance is checked with.
	 * @param instanceId the instance
	 * @return the instance interval if set, the global interval otherwise
	 */
	public Duration getInterval(InstanceId instanceId) {
		return this.instanceIntervals.getOrDefault(instanceId, this.interval);
	}

	private void scheduleInstanceCheck(InstanceId instanceId, Duration instanceInterval) {
		Disposable subscription = Flux.interval(instanceInterval, Objects.requireNonNull(this.scheduler))
			.onBackpressureDrop()
			.doOnSubscribe(
					(s) -> log.debug("Scheduled {}-check for {} every {}", this.name, instanceId, instanceInterval))
			.flatMap((i) -> this.checkIfIdle(instanceId).onErrorResume((Throwable error) -> {
				this.retryConsumer.accept(error);
				return Mono.empty();
			}))
			.subscribe(null, (Throwable error) -> log.error("Unexpected error in {}-check for {}", this.name,
					instanceId, error));
		Disposable previous = this.instanceSubscriptions.put(instanceId, subscription);
		if (previous != null) {
			previous.dispose();
		}
	}

	private void cancelInstanceCheck(InstanceId instanceId) {
		Disposable subscription = this.instanceSubscriptions.remove(instanceId);
		if (subscription != null) {
			subscription.dispose();
		}
	}

	private Retry createRetrySpec() {
		return Retry.backoff(Long.MAX_VALUE, Duration.ofSeconds(1))
			.maxBackoff(maxBackoff)
			.doBeforeRetry((s) -> this.retryConsumer.accept(s.failure()));
	}

	public void markAsChecked(InstanceId instanceId) {
		this.lastChecked.put(instanceId, Instant.now());
	}

	Mono<Void> checkNow(InstanceId instanceId) {
		// The first check starts immediately. Only schedule another once it finishes.
		this.lastChecked.putIfAbsent(instanceId, Instant.MAX);
		return this.checkFn.apply(instanceId);
	}

	void stopChecking(InstanceId instanceId) {
		this.lastChecked.remove(instanceId);
		this.instanceIntervals.remove(instanceId);
		cancelInstanceCheck(instanceId);
	}

	void markAsCheckedIfTracked(InstanceId instanceId) {
		// An in-flight check may finish after the instance was deregistered.
		this.lastChecked.replace(instanceId, Instant.now());
	}

	protected Publisher<Void> checkAllInstances() {
		log.debug("check {} for all instances", this.name);
		Instant expiration = Instant.now().minus(this.minRetention);
		return Flux.fromIterable(this.lastChecked.entrySet())
			.filter((entry) -> !this.instanceIntervals.containsKey(entry.getKey()))
			.filter((entry) -> entry.getValue().isBefore(expiration))
			.map(Map.Entry::getKey)
			.flatMap(this::checkIfIdle)
			.then();
	}

	private Mono<Void> checkIfIdle(InstanceId id) {
		if (!this.checksInProgress.add(id)) {
			return Mono.empty();
		}
		return Mono.defer(() -> this.checkFn.apply(id)).doFinally((signal) -> this.checksInProgress.remove(id));
	}

	public void stop() {
		this.instanceSubscriptions.keySet().forEach(this::cancelInstanceCheck);
		if (this.subscription != null) {
			this.subscription.dispose();
			this.subscription = null;
		}
		if (this.scheduler != null) {
			this.scheduler.dispose();
			this.scheduler = null;
		}
	}

}
