import { waitFor } from '@testing-library/vue';
import { HttpResponse, http } from 'msw';
import { ReplaySubject, Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerWithOneInstance } from '@/mocks/fixtures/eventStream/registerWithOneInstance';
import { registerWithTwoInstances } from '@/mocks/fixtures/eventStream/registerWithTwoInstances';
import { server } from '@/mocks/server';
import Application from '@/services/application';
import ApplicationStore from '@/store';

describe('store', () => {
  let applicationStore;

  let mockSubject;
  vi.spyOn(Application, 'getStream').mockImplementation(function () {
    return mockSubject;
  });

  let changedListener;
  let addedListener;
  let updateListener;
  let removedListener;

  beforeEach(() => {
    server.use(
      http.get('/applications', () => {
        return HttpResponse.json([]);
      }),
    );

    changedListener = vi.fn();
    addedListener = vi.fn();
    updateListener = vi.fn();
    removedListener = vi.fn();

    mockSubject = new ReplaySubject();
    applicationStore = new ApplicationStore();
    applicationStore.start();
    applicationStore.addEventListener('changed', changedListener);
    applicationStore.addEventListener('added', addedListener);
    applicationStore.addEventListener('updated', updateListener);
    applicationStore.addEventListener('removed', removedListener);
    applicationStore.addEventListener('error', (error) => console.error(error));
  });

  afterEach(() => {
    applicationStore.stop();
  });

  it('registers a new instance', async () => {
    mockSubject.next({ data: registerWithOneInstance });

    await waitFor(() => {
      const applications = applicationStore.applications;
      expect(applications).toHaveLength(1);
      expect(applications[0].instances).toHaveLength(1);
    });

    expect(changedListener).toHaveBeenCalled();
    expect(addedListener).toHaveBeenCalled();
    expect(updateListener).not.toHaveBeenCalled();
    expect(removedListener).not.toHaveBeenCalled();
  });

  it('registers one instance and then another one', async () => {
    mockSubject.next({ data: registerWithOneInstance });
    mockSubject.next({ data: registerWithTwoInstances });

    await waitFor(() => {
      const applications = applicationStore.applications;
      expect(applications).toHaveLength(1);
      expect(applications[0].instances).toHaveLength(2);
    });

    expect(changedListener).toHaveBeenCalled();
    expect(addedListener).toHaveBeenCalled();
    expect(updateListener).toHaveBeenCalled();
    expect(removedListener).not.toHaveBeenCalled();
  });

  it('deregisters an instance', async () => {
    mockSubject.next({ data: registerWithTwoInstances });
    mockSubject.next({ data: registerWithOneInstance });

    await waitFor(() => {
      const applications = applicationStore.applications;
      expect(applications).toHaveLength(1);
      expect(applications[0].instances).toHaveLength(1);
    });

    expect(changedListener).toHaveBeenCalled();
    expect(addedListener).toHaveBeenCalled();
    expect(updateListener).toHaveBeenCalled();
    expect(removedListener).not.toHaveBeenCalled();
  });

  it('removes an application', async () => {
    mockSubject.next({ data: registerWithOneInstance });

    await waitFor(() => {
      expect(applicationStore.applications).toHaveLength(1);
    });

    const data = { ...registerWithOneInstance, instances: [] };
    mockSubject.next({ data: data });

    await waitFor(() => {
      expect(applicationStore.applications).toHaveLength(0);
    });

    expect(changedListener).toHaveBeenCalled();
    expect(addedListener).toHaveBeenCalled();
    expect(updateListener).not.toHaveBeenCalled();
    expect(removedListener).toHaveBeenCalled();
  });
});

describe('store listeners', () => {
  it('removes the first registered listener', () => {
    const store = new ApplicationStore();
    const listener = vi.fn();

    store.addEventListener('changed', listener);
    store.removeEventListener('changed', listener);
    store._dispatchEvent('changed');

    expect(listener).not.toHaveBeenCalled();
  });

  it('removes only the given listener when several are registered', () => {
    const store = new ApplicationStore();
    const first = vi.fn();
    const second = vi.fn();
    const third = vi.fn();

    store.addEventListener('changed', first);
    store.addEventListener('changed', second);
    store.addEventListener('changed', third);
    store.removeEventListener('changed', second);
    store._dispatchEvent('changed');

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    expect(third).toHaveBeenCalledTimes(1);
  });

  it('ignores removal of a listener that was never registered', () => {
    const store = new ApplicationStore();
    const registered = vi.fn();

    store.addEventListener('changed', registered);
    store.removeEventListener('changed', vi.fn());
    store._dispatchEvent('changed');

    expect(registered).toHaveBeenCalledTimes(1);
  });
});

describe('manual refresh', () => {
  const app = (name: string, status = 'UP') =>
    new Application({ name, status, instances: [{ id: name }] });

  it('reconciles the snapshot without undoing live updates during the request', async () => {
    const store = new ApplicationStore();
    const changed = vi.fn();
    store.addEventListener('changed', changed);
    store.updateApplications([app('stale'), app('orders'), app('retired')]);
    const billing = app('billing');
    const list = vi.spyOn(Application, 'list').mockResolvedValueOnce({
      data: [app('orders'), app('retired'), billing],
    } as never);
    try {
      const pending = store.reload();
      const down = app('orders', 'DOWN');
      const catalog = app('catalog');
      store.updateApplications([
        down,
        catalog,
        new Application({ name: 'retired', instances: [] }),
      ]);
      await pending;

      expect(changed).toHaveBeenLastCalledWith([down, catalog, billing]);
    } finally {
      list.mockRestore();
    }
  });

  it('ignores a late response after a newer refresh completes', async () => {
    const store = new ApplicationStore();
    const latest = app('orders', 'DOWN');
    let finish!: () => void;
    const list = vi
      .spyOn(Application, 'list')
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = () => resolve({ data: [app('orders')] } as never);
          }),
      )
      .mockResolvedValueOnce({ data: [latest] } as never);
    try {
      const first = store.reload();
      await store.reload();
      finish();
      await first;
      expect(store.findApplicationByInstanceId('orders')).toBe(latest);
    } finally {
      list.mockRestore();
    }
  });

  it('leaves the last good list in place if the request fails', async () => {
    const store = new ApplicationStore();
    const current = app('orders');
    store.updateApplications([current]);
    const list = vi
      .spyOn(Application, 'list')
      .mockRejectedValueOnce(new Error('Offline'));
    try {
      await expect(store.reload()).rejects.toThrow('Offline');
      expect(store.findApplicationByInstanceId('orders')).toBe(current);
    } finally {
      list.mockRestore();
    }
  });
});

it.each([false, true])(
  'reconciles the application list on reconnect (empty snapshot: %s)',
  async (empty) => {
    vi.useFakeTimers();
    const store = new ApplicationStore();
    const first = new Application(registerWithOneInstance);
    const other = new Application({
      ...registerWithOneInstance,
      name: 'billing',
    });
    const stream = new Subject();
    vi.spyOn(Application, 'getStream').mockReturnValue(stream);
    const list = vi
      .spyOn(Application, 'list')
      .mockResolvedValueOnce({ data: [first, other] } as never)
      .mockResolvedValueOnce({ data: empty ? [] : [other] } as never);
    const changed = vi.fn();
    const removed = vi.fn();
    store.addEventListener('changed', changed);
    store.addEventListener('removed', removed);
    try {
      store.start();
      await vi.advanceTimersByTimeAsync(250);
      expect(changed).toHaveBeenLastCalledWith([first, other]);
      stream.error(new Error('connection lost'));
      await vi.advanceTimersByTimeAsync(5250);
      expect(list).toHaveBeenCalledTimes(2);
      expect(changed).toHaveBeenLastCalledWith(empty ? [] : [other]);
      expect(removed).toHaveBeenCalledWith(first);
    } finally {
      store.stop();
      list.mockRestore();
      vi.useRealTimers();
    }
  },
);
