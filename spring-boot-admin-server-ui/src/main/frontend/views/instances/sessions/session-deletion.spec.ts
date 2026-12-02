import { flushPromises, shallowMount } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';

import SessionsList from './sessions-list.vue';

import { applications } from '@/mocks/applications/data';
import Application from '@/services/application';

it('finishes a bulk deletion and retries only the failed sessions', async () => {
  const instance = new Application(applications[0]).instances[0];
  const remove = vi
    .spyOn(instance, 'deleteSession')
    .mockResolvedValue({} as never)
    .mockResolvedValueOnce({} as never)
    .mockRejectedValueOnce({ response: { status: 503 } });
  const wrapper = shallowMount(SessionsList, {
    props: { instance, sessions: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] },
    global: { mocks: { $t: (key) => key }, stubs: { RouterLink: true } },
  });
  await wrapper.vm.deleteAllSessions();
  await flushPromises();
  expect(remove.mock.calls).toEqual([['a'], ['b'], ['c']]);
  expect(wrapper.vm.deletingAll).toBe('failed');
  expect(wrapper.emitted('deleted')).toEqual([['*']]);
  await wrapper.vm.deleteAllSessions();
  expect(remove.mock.calls).toEqual([['a'], ['b'], ['c'], ['b']]);
  expect(wrapper.vm.deletingAll).toBe('completed');
});

it('lets the operator retry a failed deletion', async () => {
  const instance = new Application(applications[0]).instances[0];
  const remove = vi
    .spyOn(instance, 'deleteSession')
    .mockRejectedValueOnce({ response: { status: 503 } })
    .mockResolvedValue({} as never);
  const wrapper = shallowMount(SessionsList, {
    props: { instance, sessions: [{ id: 'active' }] },
    global: {
      mocks: { $t: (key: string) => key },
      stubs: { RouterLink: true },
    },
  });
  const button = wrapper.get('td button');
  await button.trigger('click');
  await vi.waitFor(() => expect(button.text()).toContain('term.failed'));
  expect(button.attributes('disabled')).toBeUndefined();
  await button.trigger('click');
  await vi.waitFor(() =>
    expect(wrapper.emitted('deleted')).toEqual([['active']]),
  );
  expect(remove).toHaveBeenCalledTimes(2);
});
