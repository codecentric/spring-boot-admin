import { screen } from '@testing-library/vue';
import { afterEach, expect, it, vi } from 'vitest';

import sbaConfig from '@/sba-config';
import Instance from '@/services/instance';
import { render } from '@/test-utils';
import DetailsGc from '@/views/instances/details/details-gc.vue';
import DetailsMemory from '@/views/instances/details/details-memory.vue';
import DetailsThreads from '@/views/instances/details/details-threads.vue';

afterEach(() => vi.useRealTimers());

const reading = {
  data: {
    availableTags: [],
    baseUnit: 'seconds',
    measurements: [
      { statistic: 'COUNT', value: 37 },
      { statistic: 'TOTAL_TIME', value: 2 },
      { statistic: 'MAX', value: 1 },
    ],
  },
};

it.each([
  { panel: DetailsGc, metric: 'gc', value: '37' },
  { panel: DetailsMemory, metric: 'memory', value: '37 B' },
  { panel: DetailsThreads, metric: 'threads', value: '37' },
] as const)(
  'resumes $metric readings after an outage',
  async ({ panel, metric, value }) => {
    vi.useFakeTimers();
    const instance = new Instance({ id: 'orders' });
    const fetch = vi.fn().mockRejectedValue(new Error('Metrics unavailable'));
    instance.fetchMetric = fetch;
    const { unmount } = render(panel, {
      props: { instance, ...(metric === 'memory' && { type: 'heap' }) },
      global: { stubs: { MemChart: true, ThreadsChart: true } },
    });
    try {
      const interval = sbaConfig.uiSettings.pollTimer[metric];
      await vi.advanceTimersByTimeAsync(6 * interval);
      expect(screen.getByText('Metrics unavailable')).toBeInTheDocument();
      fetch.mockResolvedValue(reading);
      await vi.advanceTimersByTimeAsync(interval);
      expect(screen.queryByText('Metrics unavailable')).toBeNull();
      expect(screen.getAllByText(value).length).toBeGreaterThan(0);
    } finally {
      unmount();
    }
  },
);

it('skips ticks while a GC request is still pending', async () => {
  vi.useFakeTimers();
  const instance = new Instance({ id: 'slow' });
  let finish!: (response: typeof reading) => void;
  const fetch = vi
    .fn()
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValue(reading);
  instance.fetchMetric = fetch;
  const { unmount } = render(DetailsGc, { props: { instance } });
  try {
    const interval = sbaConfig.uiSettings.pollTimer.gc;
    await vi.advanceTimersByTimeAsync(3 * interval);
    finish(reading);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(interval);
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally {
    unmount();
  }
});
