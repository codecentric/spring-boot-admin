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
    :id="`memory-details-panel__${type}__${instance.id}`"
    v-model="panelOpen"
    :title="$t('instances.details.memory.title') + `: ${name}`"
  >
    <template v-if="current" #title>
      <div
        class="ml-2 text-xs font-mono transition-opacity flex-1 justify-items-end"
        :class="{ 'opacity-0': panelOpen }"
      >
        <div class="flex">
          {{ prettyBytes(current.used) }} /
          {{ prettyBytes(current.committed) }} /
          {{ prettyBytes(current.max) }}
        </div>
      </div>
    </template>

    <div>
      <sba-alert v-if="error" :error="error" :title="$t('term.fetch_failed')" />

      <div v-if="current" class="flex w-full">
        <div v-if="current.metaspace" class="flex-1 text-center">
          <p
            id="metrics.metaspace"
            class="font-bold"
            v-text="$t('instances.details.memory.metaspace')"
          />
          <p
            aria-labelledby="metrics.metaspace"
            v-text="prettyBytes(current.metaspace)"
          />
        </div>
        <div class="flex-1 text-center">
          <p
            id="metrics.memory.used"
            class="font-bold"
            v-text="$t('instances.details.memory.used')"
          />
          <p
            aria-labelledby="metrics.memory.used"
            v-text="prettyBytes(current.used)"
          />
        </div>
        <div class="flex-1 text-center">
          <p
            id="metrics.memory.size"
            class="font-bold"
            v-text="$t('instances.details.memory.size')"
          />
          <p
            aria-labelledby="metrics.memory.size"
            v-text="prettyBytes(current.committed)"
          />
        </div>
        <div v-if="current.max >= 0" class="flex-1 text-center">
          <p
            id="metrics.memory.max"
            class="font-bold"
            v-text="$t('instances.details.memory.max')"
          />
          <p
            aria-labelledby="metrics.memory.max"
            v-text="prettyBytes(current.max)"
          />
        </div>
      </div>

      <MemChart v-if="chartData.length > 0" :data="chartData" />
    </div>
  </sba-accordion>
</template>

<script lang="ts">
import moment from 'moment';
import prettyBytes from 'pretty-bytes';
import { Subject, takeUntil } from 'rxjs';
import { defineComponent } from 'vue';

import SbaAccordion from '@/components/sba-accordion.vue';

import subscribing from '@/mixins/subscribing';
import sbaConfig from '@/sba-config';
import Instance from '@/services/instance';
import MemChart from '@/views/instances/details/mem-chart.vue';
import { pollMetrics } from '@/views/instances/details/pollMetrics';

export default defineComponent({
  name: 'DetailsMemory',
  components: { SbaAccordion, MemChart },
  mixins: [subscribing],
  props: {
    instance: {
      type: Instance,
      required: true,
    },
    type: {
      type: String,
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
  computed: {
    name() {
      switch (this.type) {
        case 'heap':
          return 'Heap';
        case 'nonheap':
          return 'Non heap';
        default:
          return this.type;
      }
    },
  },
  watch: {
    instance: {
      handler: 'initMetrics',
      immediate: true,
    },
  },
  methods: {
    initMetrics() {
      const firstInit = this.currentInstanceId === null;
      const changedInstance = this.currentInstanceId !== this.instance.id;
      if (
        !changedInstance &&
        this.currentInstanceUpdateKey === this.instance.version
      )
        return;

      this.currentInstanceId = this.instance.id;
      this.currentInstanceUpdateKey = this.instance.version;
      if (changedInstance) {
        this.hasLoaded = false;
        this.error = null;
        this.current = null;
        this.chartData = [];
      }

      // The subscribing mixin starts the initial poll in its created hook.
      if (!firstInit) {
        this.unsubscribe();
        this.destroy$ = new Subject();
        this.subscribe();
      }
    },
    prettyBytes,
    async fetchMetrics() {
      const [responseMax, responseUsed, responseCommitted] = await Promise.all([
        this.instance.fetchMetric('jvm.memory.max', { area: this.type }),
        this.instance.fetchMetric('jvm.memory.used', { area: this.type }),
        this.instance.fetchMetric('jvm.memory.committed', {
          area: this.type,
        }),
      ]);
      const hasMetaspace = responseUsed.data.availableTags.some(
        (tag) => tag.tag === 'id' && tag.values.includes('Metaspace'),
      );
      const responseMetaspace =
        this.type === 'nonheap' && hasMetaspace
          ? await this.instance.fetchMetric('jvm.memory.used', {
              area: this.type,
              id: 'Metaspace',
            })
          : null;
      return {
        max: responseMax.data.measurements[0].value,
        used: responseUsed.data.measurements[0].value,
        metaspace: responseMetaspace
          ? responseMetaspace.data.measurements[0].value
          : null,
        committed: responseCommitted.data.measurements[0].value,
      };
    },
    createSubscription() {
      return pollMetrics(
        sbaConfig.uiSettings.pollTimer.memory,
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
});
</script>

<style lang="css">
@reference "../../../index.css";
.memory-current {
  margin-bottom: 0 !important;
}
</style>
