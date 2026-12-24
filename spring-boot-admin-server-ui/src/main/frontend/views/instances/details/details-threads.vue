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
  <sba-accordion
    v-if="hasLoaded"
    :id="`threads-details-panel__${instance.id}`"
    v-model="panelOpen"
    :title="$t('instances.details.threads.title')"
  >
    <template v-if="current" #title>
      <div
        class="ml-2 text-xs font-mono transition-opacity flex-1 justify-items-end"
        :class="{ 'opacity-0': panelOpen }"
      >
        <ul class="flex gap-4">
          <li>
            <span class="block 2xl:inline">
              {{ $t('instances.details.threads.live') }}:
            </span>
            {{ current.live }}
          </li>
          <li>
            <span class="block 2xl:inline">
              {{ $t('instances.details.threads.daemon') }}:
            </span>
            {{ current.daemon }}
          </li>
          <li>
            <span class="block 2xl:inline">
              {{ $t('instances.details.threads.peak_live') }}:
            </span>
            {{ current.peak }}
          </li>
        </ul>
      </div>
    </template>

    <div>
      <sba-alert v-if="error" :error="error" :title="$t('term.fetch_failed')" />

      <div v-if="current" class="flex w-full">
        <div class="flex-1 text-center">
          <p class="font-bold" v-text="$t('instances.details.threads.live')" />
          <p v-text="current.live" />
        </div>
        <div class="flex-1 text-center">
          <p
            class="font-bold"
            v-text="$t('instances.details.threads.daemon')"
          />
          <p v-text="current.daemon" />
        </div>
        <div class="flex-1 text-center">
          <p
            class="font-bold"
            v-text="$t('instances.details.threads.peak_live')"
          />
          <p v-text="current.peak" />
        </div>
      </div>

      <threads-chart v-if="chartData.length > 0" :data="chartData" />
    </div>
  </sba-accordion>
</template>

<script>
import moment from 'moment';
import { Subject, takeUntil } from 'rxjs';

import SbaAccordion from '@/components/sba-accordion.vue';

import subscribing from '@/mixins/subscribing';
import sbaConfig from '@/sba-config';
import Instance from '@/services/instance';
import { pollMetrics } from '@/views/instances/details/pollMetrics';
import threadsChart from '@/views/instances/details/threads-chart';

export default {
  components: { SbaAccordion, threadsChart },
  mixins: [subscribing],
  props: {
    instance: {
      type: Instance,
      required: true,
    },
  },
  data: () => ({
    panelOpen: true,
    hasLoaded: false,
    error: null,
    current: null,
    chartData: [],
    currentInstanceId: null,
    currentInstanceUpdateKey: null,
  }),
  watch: {
    instance: {
      handler: 'initMetrics',
      immediate: true,
    },
  },
  methods: {
    initMetrics() {
      const updateKey = this.instance.id;
      const firstInit = this.currentInstanceId === null;
      if (
        this.instance.id !== this.currentInstanceId ||
        updateKey !== this.currentInstanceUpdateKey
      ) {
        this.currentInstanceId = this.instance.id;
        this.currentInstanceUpdateKey = updateKey;
        this.error = null;
        this.hasLoaded = false;
        this.current = null;
        this.chartData = [];

        // Restart polling immediately so SSE updates refresh the view.
        if (!firstInit) {
          // Stop old subscription and start fresh
          this.unsubscribe();
          // Recreate destroy$ so new subscription can use takeUntil properly
          this.destroy$ = new Subject();
          this.subscribe();
        }
      }
    },
    async fetchMetrics() {
      const [live, peak, daemon] = await Promise.all([
        this.instance.fetchMetric('jvm.threads.live'),
        this.instance.fetchMetric('jvm.threads.peak'),
        this.instance.fetchMetric('jvm.threads.daemon'),
      ]);
      return {
        live: live.data.measurements[0].value,
        peak: peak.data.measurements[0].value,
        daemon: daemon.data.measurements[0].value,
      };
    },
    createSubscription() {
      return pollMetrics(
        sbaConfig.uiSettings.pollTimer.threads,
        this.fetchMetrics,
        (error) => {
          this.hasLoaded = true;
          this.error = error;
        },
      )
        .pipe(takeUntil(this.destroy$))
        .subscribe((data) => {
          this.hasLoaded = true;
          this.error = null;
          this.current = data;
          this.chartData.push({ ...data, timestamp: moment().valueOf() });
        });
    },
  },
};
</script>

<style lang="css">
@reference "../../../index.css";
.threads-current {
  margin-bottom: 0 !important;
}
</style>
