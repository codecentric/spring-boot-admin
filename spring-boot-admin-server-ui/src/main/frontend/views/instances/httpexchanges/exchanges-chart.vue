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
  <div
    class="exchange-chart"
    @mousedown="startSelection"
    @mousemove="updateSelection"
    @mouseup="finishSelection"
    @mouseleave="cancelSelection"
  >
    <canvas ref="chartCanvas" />
    <div
      v-if="selectionStyle"
      class="exchange-chart__selection"
      :style="selectionStyle"
    />
  </div>
</template>

<script>
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  LinearScale,
  TimeScale,
  Tooltip,
} from 'chart.js';
import 'chartjs-adapter-moment';
import { parse } from 'iso8601-duration';
import moment from 'moment';
import { markRaw } from 'vue';

import { toMilliseconds } from '@/utils/iso8601-duration';

Chart.register(
  BarController,
  BarElement,
  CategoryScale,
  LinearScale,
  TimeScale,
  Tooltip,
);

const interval = 1000;

export default {
  props: {
    exchanges: {
      type: Array,
      default: () => [],
    },
  },
  emits: ['select'],
  data: () => ({
    chart: null,
    selectionStartX: null,
    selectionEndX: null,
  }),
  computed: {
    selectionStyle() {
      if (this.selectionStartX === null || this.selectionEndX === null) {
        return null;
      }

      const left = Math.min(this.selectionStartX, this.selectionEndX);
      const width = Math.abs(this.selectionEndX - this.selectionStartX);

      return {
        left: `${left}px`,
        width: `${width}px`,
      };
    },
    chartData() {
      const buckets = new Map();
      for (const exchange of this.exchanges) {
        const timeStart =
          Math.floor(exchange.timestamp.valueOf() / interval) * interval;
        let bucket = buckets.get(timeStart);
        if (!bucket) {
          bucket = {
            timeStart,
            totalCount: 0,
            totalSuccess: 0,
            totalClientErrors: 0,
            totalServerErrors: 0,
            totalTime: 0,
            maxTime: 0,
          };
          buckets.set(timeStart, bucket);
        }
        bucket.totalCount++;
        if (exchange.isSuccess()) bucket.totalSuccess++;
        else if (exchange.isClientError()) bucket.totalClientErrors++;
        else if (exchange.isServerError()) bucket.totalServerErrors++;

        if (exchange.timeTaken) {
          const millis = toMilliseconds(parse(exchange.timeTaken));
          bucket.totalTime += millis;
          bucket.maxTime = Math.max(bucket.maxTime, millis);
        }
      }
      return [...buckets.values()].sort((a, b) => a.timeStart - b.timeStart);
    },
  },
  watch: {
    chartData: 'updateChart',
  },
  mounted() {
    this.initChart();
  },
  beforeUnmount() {
    if (this.chart) {
      this.chart.destroy();
      this.chart = null;
    }
  },
  methods: {
    getChartPixel(event) {
      if (!this.chart) {
        return null;
      }

      const canvas = this.$refs.chartCanvas;
      const rect = canvas.getBoundingClientRect();
      const chartArea = this.chart.chartArea;
      const x = event.clientX - rect.left;

      return Math.max(chartArea.left, Math.min(chartArea.right, x));
    },

    startSelection(event) {
      const x = this.getChartPixel(event);

      if (x === null) {
        return;
      }

      this.selectionStartX = x;
      this.selectionEndX = x;
    },

    updateSelection(event) {
      if (this.selectionStartX === null) {
        return;
      }

      this.selectionEndX = this.getChartPixel(event);
    },

    finishSelection() {
      if (this.selectionStartX === null || this.selectionEndX === null) {
        return;
      }

      const startPixel = Math.min(this.selectionStartX, this.selectionEndX);
      const endPixel = Math.max(this.selectionStartX, this.selectionEndX);

      this.selectionStartX = null;
      this.selectionEndX = null;

      if (endPixel - startPixel < 5) {
        this.$emit('select', null);
        return;
      }

      const xScale = this.chart.scales.x;

      const selectedExchanges = this.exchanges.filter((exchange) => {
        const exchangePixel = xScale.getPixelForValue(exchange.timestamp);

        return exchangePixel >= startPixel && exchangePixel <= endPixel;
      });

      if (selectedExchanges.length === 0) {
        this.$emit('select', null);
        return;
      }

      const timestamps = selectedExchanges.map(
        (exchange) => exchange.timestamp,
      );

      this.$emit('select', [moment.min(timestamps), moment.max(timestamps)]);
    },

    cancelSelection() {
      this.selectionStartX = null;
      this.selectionEndX = null;
    },
    initChart() {
      const ctx = this.$refs.chartCanvas.getContext('2d');

      this.chart = markRaw(
        new Chart(ctx, {
          type: 'bar',
          data: {
            labels: [],
            datasets: [
              {
                label: this.$t(
                  'instances.httpexchanges.chart.successful_requests',
                ),
                data: [],
                backgroundColor: 'rgba(72, 199, 142, 0.8)',
                stack: 'stack0',
              },
              {
                label: this.$t('instances.httpexchanges.chart.status_4xx'),
                data: [],
                backgroundColor: 'rgba(255, 224, 138, 0.8)',
                stack: 'stack0',
              },
              {
                label: this.$t('instances.httpexchanges.chart.status_5xx'),
                data: [],
                backgroundColor: 'rgba(241, 70, 104, 0.8)',
                stack: 'stack0',
              },
            ],
          },
          options: {
            datasets: { bar: { maxBarThickness: 24 } },
            responsive: true,
            maintainAspectRatio: false,
            scales: {
              x: {
                type: 'time',
                time: {
                  minUnit: 'second',
                  displayFormats: {
                    second: 'HH:mm:ss',
                  },
                },
                grid: {
                  display: false,
                },
              },
              y: {
                stacked: true,
                beginAtZero: true,
                grid: {
                  color: 'rgba(181, 181, 181, 0.2)',
                  drawBorder: false,
                },
                ticks: {
                  precision: 0,
                },
              },
            },
            plugins: {
              tooltip: {
                mode: 'index',
                intersect: false,
                callbacks: {
                  footer: (tooltipItems) => {
                    const index = tooltipItems[0].dataIndex;
                    const bucket = this.chartData[index];
                    if (!bucket) return '';

                    const avgTime =
                      bucket.totalCount > 0
                        ? Math.floor(bucket.totalTime / bucket.totalCount)
                        : 0;

                    return [
                      `${this.$t('instances.httpexchanges.chart.total_requests')}: ${bucket.totalCount}`,
                      `${this.$t('instances.httpexchanges.chart.max_time')}: ${bucket.maxTime.toFixed(0)}ms`,
                      `${this.$t('instances.httpexchanges.chart.avg_time')}: ${avgTime.toFixed(0)}ms`,
                    ];
                  },
                },
              },
            },
          },
        }),
      );

      this.updateChart();
    },
    updateChart() {
      if (!this.chart) return;

      const data = this.chartData;
      const labels = data.map((d) => d.timeStart);
      const successData = data.map((d) => d.totalSuccess);
      const clientErrorData = data.map((d) => d.totalClientErrors);
      const serverErrorData = data.map((d) => d.totalServerErrors);

      this.chart.data.labels = labels;
      this.chart.data.datasets[0].data = successData;
      this.chart.data.datasets[1].data = clientErrorData;
      this.chart.data.datasets[2].data = serverErrorData;

      this.chart.update('none');
    },
  },
};
</script>

<style lang="css">
@reference "../../../index.css";
.exchange-chart {
  height: 200px;
  position: relative;
  user-select: none;
  width: 100%;
}

.exchange-chart__selection {
  background: rgba(50, 115, 220, 0.2);
  border: 1px solid rgba(50, 115, 220, 0.6);
  bottom: 0;
  pointer-events: none;
  position: absolute;
  top: 0;
}
</style>
