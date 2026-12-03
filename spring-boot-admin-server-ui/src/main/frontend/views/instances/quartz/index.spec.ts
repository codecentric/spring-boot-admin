import { screen } from '@testing-library/vue';
import { HttpResponse, http } from 'msw';
import { expect, it } from 'vitest';

import Quartz from './index.vue';

import { applications } from '@/mocks/applications/data';
import { server } from '@/mocks/server';
import Application from '@/services/application';
import { render } from '@/test-utils';

const showQuartz = () =>
  render(Quartz, {
    props: { instance: new Application(applications[0]).instances[0] },
  });

it('shows the empty state for a successfully loaded empty scheduler', async () => {
  server.use(
    http.get('*/actuator/quartz/:kind', () =>
      HttpResponse.json({ groups: {} }),
    ),
  );
  showQuartz();
  expect(await screen.findByText('instances.quartz.no_data')).toBeVisible();
});

it('keeps jobs visible and reports a failed trigger lookup', async () => {
  server.use(
    http.get('*/actuator/quartz/jobs', () =>
      HttpResponse.json({ groups: { main: { jobs: ['daily-job'] } } }),
    ),
    http.get('*/actuator/quartz/jobs/main/daily-job', () =>
      HttpResponse.json({
        group: 'main',
        name: 'daily-job',
        className: 'example.DailyJob',
        triggers: [],
      }),
    ),
    http.get(
      '*/actuator/quartz/triggers',
      () => new HttpResponse(null, { status: 503 }),
    ),
  );
  showQuartz();
  expect(await screen.findByText(/503/)).toBeVisible();
  expect(screen.getByText('daily-job')).toBeVisible();
  expect(
    screen.queryByText('instances.quartz.no_data'),
  ).not.toBeInTheDocument();
});

it('counts only triggers ready to fire as active', async () => {
  const states = ['ERROR', 'COMPLETE', 'NONE', 'BLOCKED', 'NORMAL', 'PAUSED'];
  server.use(
    http.get('*/actuator/quartz/jobs', () => HttpResponse.json({ groups: {} })),
    http.get('*/actuator/quartz/triggers', () =>
      HttpResponse.json({ groups: { main: { triggers: states } } }),
    ),
    http.get('*/actuator/quartz/triggers/main/:name', ({ params }) =>
      HttpResponse.json({
        name: params.name,
        group: 'main',
        state: params.name,
        type: 'simple',
        priority: 5,
      }),
    ),
  );
  showQuartz();
  const label = await screen.findByText('instances.quartz.active_triggers');
  expect(label.nextElementSibling).toHaveTextContent(/^1$/);
  expect(
    screen.getByText('instances.quartz.paused_triggers').nextElementSibling,
  ).toHaveTextContent(/^1$/);
});
