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
    :id="`health-datasource-panel__${instance.id}`"
    :title="
      $t('instances.details.datasource.title', { dataSource: dataSource })
    "
  >
    <sba-alert v-if="error" :error="error" :title="$t('term.fetch_failed')" />

    <dl
      v-if="current"
      class="px-4 py-3 sm:grid sm:grid-cols-6 sm:gap-4 sm:px-6"
    >
      <dt
        class="text-sm font-medium text-gray-500 sm:col-span-4"
        v-text="$t('instances.details.datasource.active_connections')"
      />
      <dd
        class="mt-1 text-sm text-gray-900 sm:mt-0 sm:col-span-2 sm:text-right"
        v-text="current.active"
      />

      <dt
        class="text-sm font-medium text-gray-500 sm:col-span-4"
        v-text="$t('instances.details.datasource.min_connections')"
      />
      <dd
        class="mt-1 text-sm text-gray-900 sm:mt-0 sm:col-span-2 sm:text-right"
        v-text="current.min"
      />

      <dt
        class="text-sm font-medium text-gray-500 sm:col-span-4"
        v-text="$t('instances.details.datasource.max_connections')"
      />
      <dd
        v-if="current.max >= 0"
        class="mt-1 text-sm text-gray-900 sm:mt-0 sm:col-span-2 sm:text-right"
        v-text="current.max"
      />
      <dd
        v-else
        class="mt-1 text-sm text-gray-900 sm:mt-0 sm:col-span-2 sm:text-right"
        v-text="$t('instances.details.datasource.unlimited')"
      />
    </dl>
    <datasource-chart v-if="chartData.length > 0" :data="chartData" />
  </sba-accordion>
</template>

<script>
import {
  EMPTY,
  Subject,
  catchError,
  exhaustMap,
  from,
  takeUntil,
  timer,
} from 'rxjs';

import SbaAccordion from '@/components/sba-accordion.vue';

import subscribing from '@/mixins/subscribing';
import sbaConfig from '@/sba-config';
import Instance from '@/services/instance';
import { appendChartSample } from '@/views/instances/details/chartHistory';
import datasourceChart from '@/views/instances/details/datasource-chart';

export default {
  components: { SbaAccordion, datasourceChart },
  mixins: [subscribing],
  props: {
    instance: {
      type: Instance,
      required: true,
    },
    dataSource: {
      type: String,
      required: true,
    },
  },
  data: () => ({
    hasLoaded: false,
    error: null,
    current: null,
    chartData: [],
    currentInstanceId: null,
    currentInstanceUpdateKey: null,
  }),
  watch: {
    instance: {
      handler: 'initDatasourceMetrics',
      immediate: true,
    },
  },
  methods: {
    initDatasourceMetrics() {
      const updateKey = this.instance.id;
      const firstInit = this.currentInstanceId === null;
      if (
        this.instance.id !== this.currentInstanceId ||
        updateKey !== this.currentInstanceUpdateKey
      ) {
        this.currentInstanceId = this.instance.id;
        this.currentInstanceUpdateKey = updateKey;
        this.hasLoaded = false;
        this.error = null;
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
      const tags = { name: this.dataSource };
      const [active, min, max] = await Promise.all([
        this.instance.fetchMetric('jdbc.connections.active', tags),
        this.instance.fetchMetric('jdbc.connections.min', tags),
        this.instance.fetchMetric('jdbc.connections.max', tags),
      ]);
      return {
        active: active.data.measurements[0].value,
        min: min.data.measurements[0].value,
        max: max.data.measurements[0].value,
      };
    },
    createSubscription() {
      return timer(0, sbaConfig.uiSettings.pollTimer.datasource)
        .pipe(
          exhaustMap(() =>
            from(this.fetchMetrics()).pipe(
              catchError((error) => {
                this.hasLoaded = true;
                this.error = error;
                return EMPTY;
              }),
            ),
          ),
          takeUntil(this.destroy$),
        )
        .subscribe((data) => {
          this.hasLoaded = true;
          this.error = null;
          this.current = data;
          this.chartData = appendChartSample(this.chartData, data);
        });
    },
  },
};
</script>

<style lang="css">
@reference "../../../index.css";
.datasource-current {
  margin-bottom: 0 !important;
}
</style>
