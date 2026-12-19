import { screen } from '@testing-library/vue';
import { flushPromises } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';

import Loggers from './loggers.vue';
import { ApplicationLoggers, InstanceLoggers } from './service';

import Instance from '@/services/instance';
import { render } from '@/test-utils';

it.each(['success', 'failure'])(
  'ignores a late application %s after switching to an instance',
  async (result) => {
    const pending = Promise.withResolvers();
    const application = new ApplicationLoggers({
      fetchLoggers: () => pending.promise,
    });
    const instance = new Instance({ id: 'one' });
    instance.fetchLoggers = vi.fn().mockResolvedValue({
      data: {
        levels: ['INFO'],
        loggers: { 'instance.logger': { effectiveLevel: 'INFO' } },
      },
    });
    const { rerender } = render(Loggers, {
      props: { loggersService: application },
    });
    await rerender({ loggersService: new InstanceLoggers(instance) });
    await screen.findByText('instance.logger');

    if (result === 'success') {
      pending.resolve({
        responses: [
          {
            instanceId: 'two',
            status: 200,
            body: {
              levels: ['INFO'],
              loggers: { 'other.logger': { effectiveLevel: 'INFO' } },
            },
          },
        ],
      });
    } else {
      pending.reject(new Error('application unavailable'));
    }
    await flushPromises();

    expect(screen.getByText('instance.logger')).toBeVisible();
    expect(screen.queryByText('other.logger')).toBeNull();
    expect(screen.queryByText('Fetching of data failed.')).toBeNull();
  },
);
