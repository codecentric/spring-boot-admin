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

package de.codecentric.boot.admin.server.config;

import java.util.function.Predicate;

import com.hazelcast.cluster.Endpoint;
import com.hazelcast.cluster.Member;
import com.hazelcast.core.HazelcastInstance;
import com.hazelcast.partition.Partition;
import com.hazelcast.partition.PartitionService;
import org.junit.jupiter.api.Test;

import de.codecentric.boot.admin.server.domain.values.InstanceId;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class NotificationOwnershipPredicateTest {

	private final InstanceId id = InstanceId.of("any");

	private final HazelcastInstance hazelcastInstance = mock(HazelcastInstance.class);

	private final PartitionService partitionService = mock(PartitionService.class);

	private final Partition partition = mock(Partition.class);

	private final Member localMember = mock(Member.class);

	private Predicate<InstanceId> predicate() {
		return new AdminServerHazelcastAutoConfiguration().notificationOwnershipPredicate(this.hazelcastInstance);
	}

	private void useDataMember() {
		when(this.hazelcastInstance.getLocalEndpoint()).thenReturn(this.localMember);
		when(this.localMember.isLiteMember()).thenReturn(false);
		when(this.hazelcastInstance.getPartitionService()).thenReturn(this.partitionService);
		when(this.partitionService.getPartition(any())).thenReturn(this.partition);
	}

	@Test
	void should_be_responsible_when_local_member_owns_partition() {
		useDataMember();
		Member owner = mock(Member.class);
		when(owner.localMember()).thenReturn(true);
		when(this.partition.getOwner()).thenReturn(owner);

		assertThat(predicate().test(this.id)).isTrue();
	}

	@Test
	void should_not_be_responsible_when_remote_member_owns_partition() {
		useDataMember();
		Member owner = mock(Member.class);
		when(owner.localMember()).thenReturn(false);
		when(this.partition.getOwner()).thenReturn(owner);

		assertThat(predicate().test(this.id)).isFalse();
	}

	@Test
	void should_be_responsible_when_partition_has_no_owner() {
		useDataMember();
		when(this.partition.getOwner()).thenReturn(null);

		assertThat(predicate().test(this.id)).isTrue();
	}

	@Test
	void should_be_responsible_for_lite_member_without_checking_partitions() {
		when(this.hazelcastInstance.getLocalEndpoint()).thenReturn(this.localMember);
		when(this.localMember.isLiteMember()).thenReturn(true);

		assertThat(predicate().test(this.id)).isTrue();
		verify(this.hazelcastInstance, never()).getPartitionService();
	}

	@Test
	void should_be_responsible_for_client_endpoint() {
		when(this.hazelcastInstance.getLocalEndpoint()).thenReturn(mock(Endpoint.class));

		assertThat(predicate().test(this.id)).isTrue();
		verify(this.hazelcastInstance, never()).getPartitionService();
	}

}
