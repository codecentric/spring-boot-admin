import { fireEvent, screen } from '@testing-library/vue';
import { expect, it, vi } from 'vitest';

import CachesList from './caches-list.vue';

import { applications } from '@/mocks/applications/data';
import Application from '@/services/application';
import { render } from '@/test-utils';

it('allows a failed application eviction to be retried', async () => {
  vi.useFakeTimers();
  try {
    const application = new Application(applications[0]);
    const clear = vi
      .spyOn(application, 'clearCache')
      .mockRejectedValueOnce(new Error('west (HTTP 503)'))
      .mockResolvedValueOnce(
        {} as Awaited<ReturnType<Application['clearCache']>>,
      );
    const { emitted } = render(CachesList, {
      props: {
        application,
        instance: application.instances[0],
        scope: 'application',
        caches: [
          { key: 'default:prices', cacheManager: 'default', name: 'prices' },
        ],
      },
    });
    const button = screen.getByRole('button');
    await fireEvent.click(button);
    expect(button).toHaveTextContent('west (HTTP 503)');
    expect(emitted().cleared).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2500);
    expect(button).toBeEnabled();
    await fireEvent.click(button);
    expect(clear).toHaveBeenCalledTimes(2);
    expect(emitted().cleared).toEqual([['default:prices']]);
  } finally {
    vi.useRealTimers();
  }
});
