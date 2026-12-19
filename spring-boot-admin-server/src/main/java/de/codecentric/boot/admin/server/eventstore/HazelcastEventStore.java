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

import java.util.List;

import com.hazelcast.core.EntryAdapter;
import com.hazelcast.core.EntryEvent;
import com.hazelcast.map.IMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import de.codecentric.boot.admin.server.domain.events.InstanceEvent;
import de.codecentric.boot.admin.server.domain.values.InstanceId;

/**
 * Event-Store backed by a Hazelcast-map.
 *
 * @author Johannes Edmeier
 */
public class HazelcastEventStore extends ConcurrentMapEventStore {

	private static final Logger log = LoggerFactory.getLogger(HazelcastEventStore.class);

	private final IMap<InstanceId, List<InstanceEvent>> eventLog;

	public HazelcastEventStore(IMap<InstanceId, List<InstanceEvent>> eventLogs) {
		this(DEFAULT_MAX_LOG_SIZE_PER_AGGREGATE, eventLogs, false);
	}

	public HazelcastEventStore(IMap<InstanceId, List<InstanceEvent>> eventLogs, boolean pruneInfoUpdatedEvents) {
		this(DEFAULT_MAX_LOG_SIZE_PER_AGGREGATE, eventLogs, pruneInfoUpdatedEvents);
	}

	public HazelcastEventStore(int maxLogSizePerAggregate, IMap<InstanceId, List<InstanceEvent>> eventLog) {
		this(maxLogSizePerAggregate, eventLog, false);
	}

	public HazelcastEventStore(int maxLogSizePerAggregate, IMap<InstanceId, List<InstanceEvent>> eventLog,
			boolean pruneInfoUpdatedEvents) {
		super(maxLogSizePerAggregate, eventLog, pruneInfoUpdatedEvents);
		this.eventLog = eventLog;

		eventLog.addEntryListener(new EntryAdapter<InstanceId, List<InstanceEvent>>() {
			@Override
			public void entryAdded(EntryEvent<InstanceId, List<InstanceEvent>> event) {
				log.debug("Added {}", event);
				publishNewEvents(event, NO_LATEST_VERSION);
			}

			@Override
			public void entryUpdated(EntryEvent<InstanceId, List<InstanceEvent>> event) {
				log.debug("Updated {}", event);
				publishNewEvents(event, getLastVersion(event.getOldValue()));
			}

			private void publishNewEvents(EntryEvent<InstanceId, List<InstanceEvent>> event, long lastKnownVersion) {
				List<InstanceEvent> newEvents = event.getValue()
					.stream()
					.filter((e) -> e.getVersion() > lastKnownVersion)
					.toList();
				HazelcastEventStore.this.publish(newEvents);
			}
		}, true);
	}

	@Override
	protected boolean replaceEvents(InstanceId id, List<InstanceEvent> oldEvents, List<InstanceEvent> newEvents) {
		if (super.replaceEvents(id, oldEvents, newEvents)) {
			return true;
		}

		// A binary map can reject an unchanged history if the event details serialize
		// differently after a round trip. Check the version under the key lock instead.
		this.eventLog.lock(id);
		try {
			List<InstanceEvent> current = this.eventLog.get(id);
			if (current == null || getLastVersion(current) != getLastVersion(oldEvents)) {
				return false;
			}
			// put preserves the old value needed by the entry listener.
			this.eventLog.put(id, newEvents);
			return true;
		}
		finally {
			this.eventLog.unlock(id);
		}
	}

}
