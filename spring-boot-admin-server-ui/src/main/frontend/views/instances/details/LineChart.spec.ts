import type { ChartType } from 'chart.js';
import Chart from 'chart.js/auto';
import { expect, it, vi } from 'vitest';

import LineChart from './LineChart.vue';
import { appendChartSample } from './chartHistory';

import { render } from '@/test-utils';

vi.mock('chart.js/auto', () => ({
  default: vi.fn(
    class {
      update() {}
      destroy() {}
    },
  ),
}));

it('targets the selected dataset and reflects its visibility in the legend', () => {
  render(LineChart, {
    props: {
      label: 'timestamp',
      data: [{ timestamp: 1, used: 25, committed: 40 }],
      config: {},
      datasets: { used: { label: 'used' }, committed: { label: 'committed' } },
    },
  });
  const chartMock = vi.mocked(Chart<ChartType>).mock;
  const [, config] = chartMock.calls[0];
  const chart = Object.assign(chartMock.instances[0], {
    data: config.data,
    legend: { options: { labels: {} } },
    getDataVisibility: () => true,
    isDatasetVisible: (index: number) => index === 0,
  });
  const labels =
    config.options?.plugins?.legend?.labels?.generateLabels?.(chart);
  expect(labels).toMatchObject([
    { text: 'used', datasetIndex: 0, hidden: false },
    { text: 'committed', datasetIndex: 1, hidden: true },
  ]);
});

it('evicts the oldest samples on a long-running dashboard', () => {
  let history: { timestamp: number; used: number }[] = [];
  for (let used = 1; used <= 1250; used++) {
    history = appendChartSample(history, { used });
  }
  expect(history).toHaveLength(1000);
  expect(history[0].used).toBe(251);
  expect(history.at(-1)?.used).toBe(1250);
});

it('keeps labels, values and the x axis in sync as the sample window moves', async () => {
  const data = [
    { timestamp: 1, live: 10 },
    { timestamp: 2, live: 20 },
  ];
  const { rerender } = render(LineChart, {
    props: {
      label: 'timestamp',
      data,
      config: {},
      datasets: { live: { label: 'live' } },
    },
  });
  const mock = vi.mocked(Chart<ChartType>).mock;
  const [, config] = mock.calls.at(-1)!;
  const chart = Object.assign(mock.instances.at(-1)!, {
    data: config.data,
    options: config.options,
  });

  await rerender({
    data: [
      { timestamp: 2, live: 20 },
      { timestamp: 3, live: 30 },
    ],
  });

  expect(chart.data.labels).toEqual([2, 3]);
  expect(chart.data.datasets[0].data).toEqual([20, 30]);
  expect(chart.options.scales.x.min).toBe(2);
});
