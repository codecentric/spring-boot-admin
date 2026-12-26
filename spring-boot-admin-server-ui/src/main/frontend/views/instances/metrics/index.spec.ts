import { fireEvent, screen, waitFor } from '@testing-library/vue';
import { flushPromises } from '@vue/test-utils';
import { HttpResponse, http } from 'msw';
import { expect, it, vi } from 'vitest';

import Metrics from './index.vue';

import { applications } from '@/mocks/applications/data';
import { server } from '@/mocks/server';
import Application from '@/services/application';
import { render } from '@/test-utils';

it('keeps the tags for the selected metric when an older request finishes last', async () => {
  const instance = new Application(applications[0]).instances[0];
  const fetchMetric = vi.spyOn(instance, 'fetchMetric');
  const pending = Promise.withResolvers<void>();
  server.use(
    http.get('*/actuator/metrics', () =>
      HttpResponse.json(
        { names: ['first', 'second'] },
        {
          headers: {
            'Content-Type': 'application/vnd.spring-boot.actuator.v3+json',
          },
        },
      ),
    ),
    http.get('*/actuator/metrics/:name', async ({ params }) => {
      if (params.name === 'first') await pending.promise;
      return HttpResponse.json({
        availableTags: [{ tag: String(params.name) + '-tag', values: ['one'] }],
      });
    }),
  );
  render(Metrics, { props: { instance } });
  const selector = await screen.findByRole('combobox');
  await waitFor(() => expect(fetchMetric).toHaveBeenCalledWith('first'));

  await fireEvent.update(selector, 'second');
  expect(await screen.findByText('second-tag')).toBeVisible();
  pending.resolve();
  await fetchMetric.mock.results[0].value;
  await flushPromises();

  expect(screen.getByText('second-tag')).toBeVisible();
  expect(screen.queryByText('first-tag')).not.toBeInTheDocument();
});

it('opens a modern metric index served as application/json', async () => {
  server.use(
    http.get('*/actuator/metrics', () =>
      HttpResponse.json({ names: ['orders.processed'] }),
    ),
    http.get('*/actuator/metrics/orders.processed', () =>
      HttpResponse.json({ availableTags: [] }),
    ),
  );
  render(Metrics, {
    props: { instance: new Application(applications[0]).instances[0] },
  });
  expect(
    await screen.findByRole('option', { name: 'orders.processed' }),
  ).toBeInTheDocument();
});

const metricStub = {
  props: ['metricName'],
  template: '<span>Selected {{metricName}}</span>',
};

it('keeps usable selections without rewriting a partially invalid saved list', async () => {
  const instance = new Application(applications[0]).instances[0];
  const key = `applications/${instance.registration.name}/metrics`;
  const saved = JSON.stringify([
    null,
    { name: 'invalid', tagSelections: [null] },
    { name: 'orders', tagSelections: [{ state: 'paid' }] },
  ]);
  localStorage.setItem(key, saved);
  vi.spyOn(instance, 'fetchMetrics').mockResolvedValue({
    data: { names: [] },
    headers: { 'content-type': 'application/json' },
  } as never);

  render(Metrics, {
    props: { instance },
    global: { stubs: { Metric: metricStub } },
  });
  expect(await screen.findByText('Selected orders')).toBeVisible();
  expect(screen.queryByText('Selected invalid')).toBeNull();
  expect(localStorage.getItem(key)).toEqual(saved);
});

it('can still add a metric when the saved list is broken and storage is full', async () => {
  const instance = new Application(applications[0]).instances[0];
  localStorage.setItem(
    `applications/${instance.registration.name}/metrics`,
    '[{',
  );
  vi.spyOn(instance, 'fetchMetrics').mockResolvedValue({
    data: { names: ['orders'] },
    headers: { 'content-type': 'application/json' },
  } as never);
  vi.spyOn(instance, 'fetchMetric').mockResolvedValue({
    data: { availableTags: [] },
  } as never);
  const write = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new DOMException('Quota exceeded', 'QuotaExceededError');
  });
  try {
    render(Metrics, {
      props: { instance },
      global: { stubs: { Metric: metricStub } },
    });
    await fireEvent.click(await screen.findByRole('button'));
    expect(await screen.findByText('Selected orders')).toBeVisible();
    expect(write).toHaveBeenCalledTimes(1);
  } finally {
    write.mockRestore();
  }
});
