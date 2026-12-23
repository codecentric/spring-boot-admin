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

describe('application lookup by instance', () => {
  it('resolves dashboard rows without scanning every application', () => {
    const store = new ApplicationStore();
    const apps = Array.from(
      { length: 600 },
      (_, i) =>
        new Application({ name: 'app-' + i, instances: [{ id: 'id-' + i }] }),
    );
    const find = vi.spyOn(Application.prototype, 'findInstance');
    try {
      store.updateApplications(apps);
      apps.forEach((app) =>
        expect(store.findApplicationByInstanceId(app.instances[0].id)).toBe(
          app,
        ),
      );
      expect(find.mock.calls.length).toBe(0);
    } finally {
      find.mockRestore();
    }
  });

  it('drops old instance IDs when replicas change or an application disappears', () => {
    const store = new ApplicationStore();
    const orders = (...ids: string[]) =>
      new Application({ name: 'orders', instances: ids.map((id) => ({ id })) });
    store.updateApplications([orders('a', 'b')]);
    const updated = orders('b', 'c');
    store.updateApplications([updated]);
    expect(store.findApplicationByInstanceId('a')).toBeUndefined();
    expect(store.findApplicationByInstanceId('b')).toBe(updated);
    expect(store.findApplicationByInstanceId('c')).toBe(updated);
    store.updateApplications([orders()]);
    expect(store.findApplicationByInstanceId('c')).toBeUndefined();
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
