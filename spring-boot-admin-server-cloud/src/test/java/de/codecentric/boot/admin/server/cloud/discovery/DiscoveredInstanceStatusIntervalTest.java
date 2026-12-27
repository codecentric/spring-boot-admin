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

package de.codecentric.boot.admin.server.cloud.discovery;

import java.time.Duration;
import java.util.Map;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.cloud.client.DefaultServiceInstance;
import org.springframework.cloud.client.discovery.DiscoveryClient;
import reactor.core.publisher.Mono;

import de.codecentric.boot.admin.server.domain.entities.EventsourcingInstanceRepository;
import de.codecentric.boot.admin.server.domain.entities.InstanceRepository;
import de.codecentric.boot.admin.server.domain.values.InstanceId;
import de.codecentric.boot.admin.server.eventstore.InMemoryEventStore;
import de.codecentric.boot.admin.server.services.HashingInstanceUrlIdGenerator;
import de.codecentric.boot.admin.server.services.InstanceRegistry;
import de.codecentric.boot.admin.server.services.StatusUpdateTrigger;
import de.codecentric.boot.admin.server.services.StatusUpdater;

import static java.util.Collections.singletonList;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Verifies that the {@code status-interval} metadata of an instance found via Spring
 * Cloud Discovery reaches the {@link StatusUpdateTrigger}.
 */
class DiscoveredInstanceStatusIntervalTest {

	private final DiscoveryClient discovery = mock(DiscoveryClient.class);

	private final StatusUpdater updater = mock(StatusUpdater.class);

	private StatusUpdateTrigger trigger;

	private InstanceDiscoveryListener listener;

	@BeforeEach
	void setUp() {
		when(this.updater.updateStatus(any(InstanceId.class))).thenReturn(Mono.empty());
		when(this.updater.timeout(any())).thenReturn(this.updater);

		InMemoryEventStore eventStore = new InMemoryEventStore();
		InstanceRepository repository = new EventsourcingInstanceRepository(eventStore);
		InstanceRegistry registry = new InstanceRegistry(repository, new HashingInstanceUrlIdGenerator(),
				(instance) -> true);
		this.listener = new InstanceDiscoveryListener(this.discovery, registry, repository);
		this.trigger = new StatusUpdateTrigger(this.updater, eventStore, Duration.ofSeconds(10), Duration.ofSeconds(10),
				Duration.ofSeconds(1));
		this.trigger.start();
	}

	@AfterEach
	void tearDown() {
		this.trigger.stop();
	}

	@Test
	void should_use_status_interval_metadata_of_discovered_instance() {
		DefaultServiceInstance instance = new DefaultServiceInstance("test-1", "service", "localhost", 80, false,
				Map.of(StatusUpdateTrigger.STATUS_INTERVAL_METADATA_KEY, "20ms"));
		when(this.discovery.getServices()).thenReturn(singletonList("service"));
		when(this.discovery.getInstances("service")).thenReturn(singletonList(instance));

		this.listener.onApplicationReady(null);

		verify(this.updater, timeout(1000).atLeast(3)).updateStatus(any(InstanceId.class));
		verify(this.updater, atLeastOnce()).timeout(Duration.ofMillis(20));
	}

}
