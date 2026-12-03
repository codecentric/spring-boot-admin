import { render, screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';

import i18n from '@/i18n/index';
import { applications } from '@/mocks/applications/data';
import Application from '@/services/application';
import Metric from '@/views/instances/metrics/metric.vue';

describe('Metric', () => {
  it('renders the metric with percent format', async () => {
    const metricName = 'percent.test';
    const statisticType = 'VALUE';
    const application = new Application(applications[0]);
    const instance = application.instances[0];

    vi.spyOn(instance, 'fetchMetric').mockResolvedValue({
      data: { measurements: [{ statistic: statisticType, value: 0.1234 }] },
    } as never);
    render(Metric, {
      global: {
        plugins: [i18n],
        stubs: {
          FontAwesomeIcon: true,
        },
      },
      props: {
        metricName,
        instance,
        statisticTypes: {
          [statisticType]: 'percent',
        },
      },
    });

    expect(await screen.findByText('12.34%')).toBeInTheDocument();
  });
});

it('keeps values under the right tag when an earlier series is removed', async () => {
  const instance = new Application(applications[0]).instances[0];
  vi.spyOn(instance, 'fetchMetric').mockImplementation(
    async (_name, tags) =>
      ({
        data: {
          measurements: [
            { statistic: 'VALUE', value: tags.pool === 'read' ? 12 : 84 },
          ],
        },
      }) as never,
  );
  const read = { pool: 'read' };
  const write = { pool: 'write' };
  const { rerender } = render(Metric, {
    props: {
      instance,
      metricName: 'jdbc.connections.active',
      tagSelections: [read, write],
    },
    global: { plugins: [i18n], stubs: { FontAwesomeIcon: true } },
  });
  await screen.findByText('84');
  await rerender({ tagSelections: [write] });
  expect(screen.getByText('pool:write')).toBeVisible();
  expect(screen.getByText('84')).toBeVisible();
  expect(screen.queryByText('12')).toBeNull();
});

it('shows readings when an earlier saved tag no longer exists', async () => {
  const instance = new Application(applications[0]).instances[0];
  vi.spyOn(instance, 'fetchMetric')
    .mockRejectedValueOnce(new Error('HTTP 404'))
    .mockResolvedValue({
      data: {
        baseUnit: 'bytes',
        measurements: [{ statistic: 'VALUE', value: 3200 }],
      },
    } as never);
  render(Metric, {
    props: {
      instance,
      metricName: 'jvm.memory.used',
      tagSelections: [{ id: 'retired' }, { id: 'Metaspace' }],
      statisticTypes: { VALUE: 'bytes' },
    },
    global: { plugins: [i18n], stubs: { FontAwesomeIcon: true } },
  });
  expect(await screen.findByText('3.2 kB')).toBeVisible();
  expect(screen.getByText('id:retired')).toBeVisible();
});
