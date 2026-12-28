import userEvent from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { cloneDeep } from 'lodash-es';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { applications } from '../../../mocks/applications/data';

import Application from '@/services/application';
import Instance from '@/services/instance';
import { render } from '@/test-utils';
import Refresh from '@/views/instances/env/refresh.vue';

describe('Refresh', () => {
  const refreshInstanceContext = vi.fn().mockResolvedValue({
    data: ['spring.redis.host', 'spring.datasource.url'],
  });

  const refreshApplicationContext = vi.fn().mockResolvedValue({
    data: [
      {
        instanceId: '123',
        status: 200,
        body: '["spring.redis.host","spring.datasource.url"]',
        contentType: 'application/json',
      },
      {
        instanceId: '456',
        status: 200,
        body: '["spring.redis.host","spring.datasource.url"]',
        contentType: 'application/json',
      },
    ],
  });

  function createInstance() {
    const instance = new Instance({ id: 1233 });
    instance.refreshContext = refreshInstanceContext;
    return instance;
  }

  function createApplication() {
    const application = new Application(cloneDeep(applications[1]));
    application.instances.push(createInstance());
    application.refreshContext = refreshApplicationContext;
    return application;
  }

  beforeEach(async () => {
    render(Refresh, {
      props: {
        instance: createInstance(),
        application: createApplication(),
      },
    });
  });

  it('shows the changed configurations for the current instance', async () => {
    const refreshButton = await screen.findByText(
      'instances.env.context_refresh',
    );
    await userEvent.click(refreshButton);

    const confirmButton = await screen.findByText('Confirm');
    await userEvent.click(confirmButton);

    expect(
      await screen.findByText('instances.env.refreshed_configurations'),
    ).toBeVisible();
    expect(screen.getAllByText('spring.redis.host')).toHaveLength(1);
    expect(screen.getAllByText('spring.datasource.url')).toHaveLength(1);
  });

  it('reports failed replicas alongside the properties that did refresh', async () => {
    refreshApplicationContext.mockResolvedValueOnce({
      data: [
        { instanceId: 'a', status: 200, body: '["spring.redis.host"]' },
        { instanceId: 'b', status: 503, body: '{"error":"Unavailable"}' },
        { instanceId: 'c', status: 502, body: 'Bad Gateway' },
        { instanceId: 'd', status: 200, body: 'invalid' },
        { instanceId: 'e', status: 204 },
      ],
    });

    await userEvent.click(screen.getByRole('button', { name: 'Instance' }));
    await userEvent.click(screen.getByText('instances.env.context_refresh'));
    await userEvent.click(await screen.findByText('Confirm'));

    expect(await screen.findByText('spring.redis.host')).toBeVisible();
    expect(screen.getByText('b (HTTP 503)')).toBeVisible();
    expect(screen.getByText('c (HTTP 502)')).toBeVisible();
    expect(screen.getByText('d')).toBeVisible();
    expect(screen.queryByText('e')).not.toBeInTheDocument();
    expect(
      screen.queryByText('instances.env.context_refreshed'),
    ).not.toBeInTheDocument();
  });

  it('does not report success when every replica rejects the refresh', async () => {
    refreshApplicationContext.mockResolvedValueOnce({
      data: [{ instanceId: 'offline', status: 503 }],
    });

    await userEvent.click(screen.getByRole('button', { name: 'Instance' }));
    await userEvent.click(screen.getByText('instances.env.context_refresh'));
    await userEvent.click(await screen.findByText('Confirm'));

    expect(await screen.findByText('offline (HTTP 503)')).toBeVisible();
    expect(
      screen.queryByText('instances.env.refreshed_configurations'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('instances.env.context_refreshed'),
    ).not.toBeInTheDocument();
  });

  it('shows the changed configurations for all instances', async () => {
    const toggleScopeButton = await screen.getByRole('button', {
      name: 'Instance',
    });
    await userEvent.click(toggleScopeButton);

    const refreshButton = await screen.findByText(
      'instances.env.context_refresh',
    );
    await userEvent.click(refreshButton);

    const confirmButton = await screen.findByText('Confirm');
    await userEvent.click(confirmButton);

    expect(
      await screen.findByText('instances.env.refreshed_configurations'),
    ).toBeVisible();
    expect(screen.getAllByText('spring.redis.host')).toHaveLength(2);
    expect(screen.getAllByText('spring.datasource.url')).toHaveLength(2);
    expect(screen.getByText('instanceId: 123')).toBeVisible();
    expect(screen.getByText('instanceId: 456')).toBeVisible();
  });
});
