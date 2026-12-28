<!--
  - Copyright 2014-2018 the original author or authors.
  -
  - Licensed under the Apache License, Version 2.0 (the "License");
  - you may not use this file except in compliance with the License.
  - You may obtain a copy of the License at
  -
  -     http://www.apache.org/licenses/LICENSE-2.0
  -
  - Unless required by applicable law or agreed to in writing, software
  - distributed under the License is distributed on an "AS IS" BASIS,
  - WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
  - See the License for the specific language governing permissions and
  - limitations under the License.
  -->

<template>
  <sba-instance-section :error="errorFetch" :loading="!hasLoaded">
    <template v-if="threads" #before>
      <sba-sticky-subnav>
        <div class="text-right">
          <sba-button @click="downloadThreaddump">
            <font-awesome-icon icon="download" />&nbsp;
            <span v-text="$t('instances.threaddump.download')" />
          </sba-button>
        </div>
      </sba-sticky-subnav>
    </template>
    <sba-alert
      v-if="errorDownload"
      :error="errorDownload"
      :title="$t('instances.threaddump.download_failed')"
    />
    <sba-panel>
      <threads-list v-if="threads" :thread-timelines="orderedThreads" />
    </sba-panel>
  </sba-instance-section>
</template>

<script>
import moment from 'moment';
import { exhaustMap } from 'rxjs';

import subscribing from '@/mixins/subscribing';
import sbaConfig from '@/sba-config';
import Instance from '@/services/instance';
import { retry, timer } from '@/utils/rxjs';
import { VIEW_GROUP } from '@/views/ViewGroup';
import SbaInstanceSection from '@/views/instances/shell/sba-instance-section';
import threadsList from '@/views/instances/threaddump/threads-list';

export default {
  components: { SbaInstanceSection, threadsList },
  mixins: [subscribing],
  props: {
    instance: {
      type: Instance,
      required: true,
    },
  },
  data: () => ({
    hasLoaded: false,
    errorFetch: null,
    errorDownload: null,
    threads: {},
    threadOrder: [],
  }),
  computed: {
    orderedThreads() {
      return this.threadOrder.map((threadId) => this.threads[threadId]);
    },
  },
  methods: {
    updateTimelines(threads) {
      const now = moment().valueOf();
      const returnedThreadIds = threads.map((thread) => thread.threadId);
      threads.forEach((thread) => {
        const entry = this.threads[thread.threadId];
        // A JVM can reuse an id once the previous thread has terminated.
        if (!entry || entry.threadState === 'TERMINATED') {
          this.threads[thread.threadId] = {
            threadId: thread.threadId,
            threadState: thread.threadState,
            threadName: thread.threadName,
            timeline: [
              {
                start: now,
                end: now,
                details: thread,
                threadState: thread.threadState,
              },
            ],
          };
        } else {
          entry.threadName = thread.threadName;
          const current = entry.timeline[entry.timeline.length - 1];
          current.end = now;
          if (entry.threadState !== thread.threadState) {
            entry.threadState = thread.threadState;
            entry.timeline.push({
              start: now,
              end: now,
              details: thread,
              threadState: thread.threadState,
            });
          } else {
            current.details = thread;
          }
        }
      });

      const returned = new Set(returnedThreadIds);
      const missingThreadIds = this.threadOrder.filter(
        (id) => !returned.has(id),
      );
      missingThreadIds.forEach((id) => {
        const entry = this.threads[id];
        if (entry.threadState !== 'TERMINATED') {
          entry.threadState = 'TERMINATED';
          entry.timeline[entry.timeline.length - 1].end = now;
        }
      });
      this.threadOrder = [...returnedThreadIds, ...missingThreadIds];
    },
    async fetchThreaddump() {
      const response = await this.instance.fetchThreaddump();
      return response.data.threads;
    },
    async downloadThreaddump() {
      this.errorDownload = null;
      try {
        await this.instance.downloadThreaddump();
      } catch (error) {
        console.warn('Downloading thread dump failed.', error);
        this.errorDownload = error;
      }
    },
    createSubscription() {
      this.errorFetch = null;
      return timer(0, sbaConfig.uiSettings.pollTimer.threaddump)
        .pipe(
          exhaustMap(this.fetchThreaddump),
          retry({ count: 2, delay: 1000, resetOnSuccess: true }),
        )
        .subscribe({
          next: (threads) => {
            this.hasLoaded = true;
            this.updateTimelines(threads);
          },
          error: (error) => {
            this.hasLoaded = true;
            console.warn('Fetching threaddump failed:', error);
            this.errorFetch = error;
          },
        });
    },
  },
  install({ viewRegistry }) {
    viewRegistry.addView({
      name: 'instances/threaddump',
      parent: 'instances',
      path: 'threaddump',
      label: 'instances.threaddump.label',
      component: this,
      group: VIEW_GROUP.JVM,
      order: 400,
      isEnabled: ({ instance }) => instance.hasEndpoint('threaddump'),
    });
  },
};
</script>
