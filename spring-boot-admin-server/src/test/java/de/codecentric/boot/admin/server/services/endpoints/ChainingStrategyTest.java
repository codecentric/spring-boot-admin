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

package de.codecentric.boot.admin.server.services.endpoints;

import java.util.concurrent.atomic.AtomicBoolean;

import org.junit.jupiter.api.Test;
import reactor.core.publisher.Mono;
import reactor.test.StepVerifier;

import de.codecentric.boot.admin.server.domain.entities.Instance;
import de.codecentric.boot.admin.server.domain.values.Endpoints;
import de.codecentric.boot.admin.server.domain.values.InstanceId;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ChainingStrategyTest {

	@Test
	void invariants() {
		assertThatThrownBy(() -> new ChainingStrategy((EndpointDetectionStrategy[]) null))
			.isInstanceOf(IllegalArgumentException.class)
			.hasMessage("'delegates' must not be null.");
		assertThatThrownBy(() -> new ChainingStrategy((EndpointDetectionStrategy) null))
			.isInstanceOf(IllegalArgumentException.class)
			.hasMessage("'delegates' must not contain null.");
	}

	@Test
	void should_chain_on_empty() {
		// given
		Instance instance = Instance.create(InstanceId.of("id"));
		ChainingStrategy strategy = new ChainingStrategy((a) -> Mono.empty(), (a) -> Mono.empty(),
				(a) -> Mono.just(Endpoints.single("id", "path")));
		// when/then
		StepVerifier.create(strategy.detectEndpoints(instance))
			.expectNext(Endpoints.single("id", "path"))
			.verifyComplete();
	}

	@Test
	void should_return_empty_endpoints_when_all_empty() {
		// given
		Instance instance = Instance.create(InstanceId.of("id"));
		ChainingStrategy strategy = new ChainingStrategy((a) -> Mono.empty());
		// when/then
		StepVerifier.create(strategy.detectEndpoints(instance)).expectNext(Endpoints.empty()).verifyComplete();
	}

	@Test
	void should_not_invoke_fallback_after_success() {
		Instance instance = Instance.create(InstanceId.of("id"));
		Endpoints endpoints = Endpoints.single("info", "path");
		ChainingStrategy strategy = new ChainingStrategy((a) -> Mono.just(endpoints), (a) -> {
			throw new IllegalStateException("Fallback requires a management URL");
		});

		StepVerifier.create(strategy.detectEndpoints(instance)).expectNext(endpoints).verifyComplete();
	}

	@Test
	void should_signal_synchronous_failure_when_fallback_is_needed() {
		Instance instance = Instance.create(InstanceId.of("id"));
		ChainingStrategy strategy = new ChainingStrategy((a) -> Mono.empty(), (a) -> {
			throw new IllegalStateException("Cannot detect endpoints");
		});

		StepVerifier.create(strategy.detectEndpoints(instance)).verifyErrorMessage("Cannot detect endpoints");
	}

	@Test
	void should_not_chain_on_error() {
		AtomicBoolean subscribed = new AtomicBoolean(false);
		Instance instance = Instance.create(InstanceId.of("id"));
		ChainingStrategy strategy = new ChainingStrategy((a) -> Mono.error(new IllegalStateException("x")),
				(a) -> Mono.fromCallable(() -> {
					subscribed.set(true);
					return Endpoints.single("id", "path");
				}));

		StepVerifier.create(strategy.detectEndpoints(instance)).verifyError(IllegalStateException.class);

		assertThat(subscribed).isFalse();
	}

}
