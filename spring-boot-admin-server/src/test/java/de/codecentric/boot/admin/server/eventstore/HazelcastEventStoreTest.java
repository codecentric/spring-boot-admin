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
import java.util.List;
import java.util.Map;

import com.hazelcast.config.Config;
import com.hazelcast.core.Hazelcast;
import com.hazelcast.core.HazelcastInstance;
import com.hazelcast.map.IMap;
import org.junit.jupiter.api.Test;
import reactor.test.StepVerifier;

import de.codecentric.boot.admin.server.domain.events.InstanceEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceRegisteredEvent;
import de.codecentric.boot.admin.server.domain.events.InstanceStatusChangedEvent;
import de.codecentric.boot.admin.server.domain.values.InstanceId;
import de.codecentric.boot.admin.server.domain.values.Registration;
import de.codecentric.boot.admin.server.domain.values.StatusInfo;

import static java.util.Collections.singletonList;
import static org.assertj.core.api.Assertions.assertThat;

public class HazelcastEventStoreTest extends AbstractEventStoreTest {

	HazelcastInstance hazelcast;

	@Override
	protected HazelcastEventStore createStore(int maxLogSizePerAggregate, boolean pruneInfoUpdatedEvents) {
		Config config = new Config();
		config.getNetworkConfig().getJoin().getMulticastConfig().setEnabled(false);
		config.getNetworkConfig().getJoin().getAutoDetectionConfig().setEnabled(false);
		hazelcast = Hazelcast.newHazelcastInstance(config);
		return new HazelcastEventStore(maxLogSizePerAggregate,
				hazelcast.getMap("testList" + System.currentTimeMillis()), pruneInfoUpdatedEvents);
	}

	@Override
	protected void shutdownStore() {
		if (this.hazelcast != null) {
			this.hazelcast.shutdown();
		}
	}

	@Test
	void should_append_after_a_health_report_with_details() {
		HazelcastEventStore store = createStore(100, false);
		InstanceId id = InstanceId.of("orders");
		Registration registration = Registration.create("orders", "https://health").build();
		InstanceEvent registered = new InstanceRegisteredEvent(id, 0L, registration);
		StatusInfo status = StatusInfo.ofDown(Map.of("error", "unavailable"));
		InstanceEvent down = new InstanceStatusChangedEvent(id, 1L, status);
		InstanceEvent up = new InstanceStatusChangedEvent(id, 2L, StatusInfo.ofUp());
		StepVerifier.create(store)
			.then(() -> StepVerifier.create(store.append(List.of(registered, down))).verifyComplete())
			.expectNext(registered, down)
			// Test one attempt to avoid hanging in append's retry loop on regression.
			.then(() -> assertThat(store.doAppend(List.of(up))).isTrue())
			.expectNext(up)
			.thenCancel()
			.verify(Duration.ofSeconds(10));
		StepVerifier.create(store.find(id)).expectNext(registered, down, up).verifyComplete();
	}

	@Test
	void should_not_overwrite_an_update_from_another_writer() {
		HazelcastEventStore store = createStore(100, false);
		InstanceId id = InstanceId.of("orders");
		Registration registration = Registration.create("orders", "https://health").build();
		InstanceEvent registered = new InstanceRegisteredEvent(id, 0L, registration);
		InstanceEvent down = new InstanceStatusChangedEvent(id, 1L, StatusInfo.ofDown());
		InstanceEvent up = new InstanceStatusChangedEvent(id, 1L, StatusInfo.ofUp());
		StepVerifier.create(store.append(List.of(registered, down))).verifyComplete();

		assertThat(store.replaceEvents(id, List.of(registered), List.of(registered, up))).isFalse();
		StepVerifier.create(store.find(id)).expectNext(registered, down).verifyComplete();
	}

	@Test
	public void should_publish_events_for_added_entries() {
		Config config = new Config();
		config.getNetworkConfig().getJoin().getMulticastConfig().setEnabled(false);
		config.getNetworkConfig().getJoin().getAutoDetectionConfig().setEnabled(false);
		HazelcastInstance hazelcastInstance = Hazelcast.newHazelcastInstance(config);
		try {
			InstanceId id = InstanceId.of("id");
			Registration registration = Registration.create("foo", "https://health").build();
			InstanceEvent event = new InstanceRegisteredEvent(id, 0L, registration);
			IMap<InstanceId, List<InstanceEvent>> eventLog = hazelcastInstance
				.getMap("testList" + System.currentTimeMillis());
			InstanceEventStore store = new HazelcastEventStore(100, eventLog);

			StepVerifier.create(store)
				.expectSubscription()
				.then(() -> eventLog.put(id, singletonList(event)))
				.expectNext(event)
				.thenCancel()
				.verify(Duration.ofSeconds(10));
		}
		finally {
			hazelcastInstance.shutdown();
		}
	}

}
