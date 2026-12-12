<!--
  - Copyright 2014-2020 the original author or authors.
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
  <sba-instance-section :error="error" :loading="!hasLoaded">
    <template #before>
      <sba-sticky-subnav>
        <div class="flex gap-2">
          <sba-input
            v-model="filter.uri"
            :placeholder="$t('term.filter')"
            class="flex-1"
            name="filter"
            type="search"
          >
            <template #prepend>
              <font-awesome-icon icon="filter" />
            </template>
            <template #append>
              <span class="button is-static">
                <span v-text="filteredExchanges.length" />
                /
                <span v-text="displayedExchanges.length" />
              </span>
            </template>
          </sba-input>

          <sba-input
            v-model="limit"
            name="limit"
            :min="0"
            class="w-32"
            type="number"
          >
            <template #prepend>
              {{ $t('instances.httpexchanges.limit') }}
            </template>
          </sba-input>

          <div class="grid grid-rows-2 grid-flow-col gap-x-2 text-sm">
            <sba-checkbox
              v-model="filter.showSuccess"
              :label="$t('instances.httpexchanges.filter.success')"
            />
            <sba-checkbox
              v-model="filter.showClientErrors"
              :label="$t('instances.httpexchanges.filter.client_errors')"
            />
            <sba-checkbox
              v-model="filter.showServerErrors"
              :label="$t('instances.httpexchanges.filter.server_errors')"
            />
            <sba-checkbox
              v-model="filter.excludeActuator"
              :label="
                $t('instances.httpexchanges.filter.exclude_actuator', {
                  actuator: managementPath,
                })
              "
            />
          </div>
          <div>
            <sba-button
              :title="$t('instances.httpexchanges.auto_follow')"
              :primary="autoFollow"
              @click="autoFollow = !autoFollow"
            >
              <font-awesome-icon :icon="faArrowsDownToLine" />
              <span
                class="sr-only"
                v-text="$t('instances.httpexchanges.auto_follow')"
              />
            </sba-button>
          </div>
        </div>
      </sba-sticky-subnav>
    </template>

    <sba-panel>
      <sba-exchanges-chart
        :exchanges="visibleExchanges"
        class="mb-6"
        @select="selectTimeRange"
      />
    </sba-panel>

    <sba-panel seamless>
      <sba-exchanges-list :exchanges="listedExchanges" />
    </sba-panel>
  </sba-instance-section>
</template>

<script>
import { faArrowsDownToLine } from '@fortawesome/free-solid-svg-icons';
import { debounce } from 'lodash-es';

import SbaCheckbox from '@/components/sba-checkbox';

import subscribing from '@/mixins/subscribing';
import Instance from '@/services/instance';
import { newHttpRecords } from '@/utils/newHttpRecords';
import { concatMap, retry, timer } from '@/utils/rxjs';
import { VIEW_GROUP } from '@/views/ViewGroup';
import { Exchange } from '@/views/instances/httpexchanges/Exchange';
import SbaExchangesChart from '@/views/instances/httpexchanges/exchanges-chart';
import SbaExchangesList from '@/views/instances/httpexchanges/exchanges-list';
import SbaInstanceSection from '@/views/instances/shell/sba-instance-section';

const addToFilter = (oldFilter, addedFilter) =>
  !oldFilter
    ? addedFilter
    : (val, key) => oldFilter(val, key) && addedFilter(val, key);

export default {
  components: {
    SbaCheckbox,
    SbaInstanceSection,
    SbaExchangesList,
    SbaExchangesChart,
  },
  mixins: [subscribing],
  props: {
    instance: {
      type: Instance,
      required: true,
    },
  },
  data: () => ({
    hasLoaded: false,
    error: null,
    exchanges: [],
    newRecords: newHttpRecords(),
    pausedExchanges: null,
    faArrowsDownToLine,
    filter: {
      excludeActuator: true,
      showSuccess: true,
      showClientErrors: true,
      showServerErrors: true,
      uri: null,
    },
    limit: 1000,
    selection: null,
    autoFollow: true,
  }),
  computed: {
    managementPath() {
      const { managementUrl, serviceUrl } = this.instance.registration;
      if (!managementUrl) return '/actuator';

      const managementPath = new URL(managementUrl).pathname.replace(
        /\/+$/,
        '',
      );
      const servicePath = serviceUrl
        ? new URL(serviceUrl).pathname.replace(/\/+$/, '')
        : '';
      if (managementPath.startsWith(`${servicePath}/`)) {
        return managementPath.slice(servicePath.length) || '/actuator';
      }
      return managementPath || '/actuator';
    },
    displayedExchanges() {
      return this.pausedExchanges ?? this.exchanges;
    },
    filteredExchanges() {
      return this.filterExchanges(this.displayedExchanges);
    },

    visibleExchanges() {
      return this.filteredExchanges.slice().sort((a, b) => b.compareTo(a));
    },

    listedExchanges() {
      const exchanges = this.visibleExchanges;

      if (!this.selection) {
        return exchanges;
      }

      const [start, end] = this.selection;

      return exchanges.filter(
        (exchange) =>
          !exchange.timestamp.isBefore(start) &&
          !exchange.timestamp.isAfter(end),
      );
    },
  },

  watch: {
    limit: debounce(function (value) {
      if (this.exchanges.length > value) {
        this.exchanges = Object.freeze(this.exchanges.slice(0, value));
      }
      if (this.pausedExchanges?.length > value) {
        this.pausedExchanges = this.pausedExchanges.slice(0, value);
      }
    }, 250),
    autoFollow(value) {
      // Polls replace the array, so a paused view can retain its own bounded window.
      this.pausedExchanges = value ? null : this.exchanges;
    },
  },
  methods: {
    selectTimeRange(selection) {
      this.selection = selection;
    },
    async fetchHttpExchanges() {
      const response = await this.instance.fetchHttpExchanges();
      return this.newRecords(response.data.exchanges).map(
        (exchange) => new Exchange(exchange),
      );
    },
    createSubscription() {
      return timer(0, 5000)
        .pipe(
          concatMap(this.fetchHttpExchanges),
          retry({ count: 2, delay: 1000, resetOnSuccess: true }),
        )
        .subscribe({
          next: (exchanges) => {
            this.hasLoaded = true;
            if (!exchanges.length) return;
            this.exchanges = [...exchanges, ...this.exchanges].slice(
              0,
              this.limit ?? 1000,
            );
            if (!this.autoFollow && !this.pausedExchanges?.length) {
              this.pausedExchanges = this.exchanges;
            }
          },
          error: (error) => {
            this.hasLoaded = true;
            console.warn('Fetching exchanges failed:', error);
            this.error = error;
          },
        });
    },
    filterExchanges(exchanges) {
      let filterFn = null;
      if (this.filter.excludeActuator) {
        filterFn = addToFilter(filterFn, (exchange) => {
          try {
            const uri = exchange.request.uri;
            const pathname = new URL(uri).pathname;
            if (this.managementPath === '/actuator') {
              return !/\/actuator(?:\/|$)/.test(pathname);
            }
            return (
              pathname !== this.managementPath &&
              !pathname.startsWith(this.managementPath + '/')
            );
          } catch {
            return true;
          }
        });
      }
      if (this.filter.uri) {
        const normalizedFilter = this.filter.uri.toLowerCase();
        filterFn = addToFilter(filterFn, (exchange) =>
          exchange.request.uri.toLowerCase().includes(normalizedFilter),
        );
      }
      if (!this.filter.showSuccess) {
        filterFn = addToFilter(filterFn, (exchange) => !exchange.isSuccess());
      }
      if (!this.filter.showClientErrors) {
        filterFn = addToFilter(
          filterFn,
          (exchange) => !exchange.isClientError(),
        );
      }
      if (!this.filter.showServerErrors) {
        filterFn = addToFilter(
          filterFn,
          (exchange) => !exchange.isServerError(),
        );
      }
      return filterFn ? exchanges.filter(filterFn) : exchanges;
    },
  },
  install({ viewRegistry }) {
    viewRegistry.addView({
      name: 'instances/httpexchanges',
      parent: 'instances',
      path: 'httpexchanges',
      component: this,
      label: 'instances.httpexchanges.label',
      group: VIEW_GROUP.WEB,
      order: 500,
      isEnabled: ({ instance }) => instance.hasEndpoint('httpexchanges'),
    });
  },
};
</script>
