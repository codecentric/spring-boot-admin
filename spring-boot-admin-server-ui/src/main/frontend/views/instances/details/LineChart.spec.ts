import type { ChartType } from 'chart.js';
import Chart from 'chart.js/auto';
import { expect, it, vi } from 'vitest';

import LineChart from './LineChart.vue';

import { render } from '@/test-utils';

vi.mock('chart.js/auto', () => ({
  default: vi.fn(
    class {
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
