import { flushPromises, shallowMount } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';

import EnvironmentManager from './env-manager.vue';

import { applications } from '@/mocks/applications/data';
import Application from '@/services/application';

it('can retry a partial update after the displayed replica already has the new value', async () => {
  const application = new Application(applications[0]);
  const update = vi
    .spyOn(application, 'setEnv')
    .mockRejectedValueOnce(new Error('b (HTTP 503)'))
    .mockResolvedValue({} as never);
  const sources = (value: string) => [
    { name: 'manager', properties: { 'pool.size': { value } } },
  ];
  const wrapper = shallowMount(EnvironmentManager, {
    props: {
      application,
      instance: application.instances[0],
      propertySources: sources('4'),
    },
    global: { mocks: { $t: (key: string) => key } },
  });
  wrapper.vm.scope = 'application';
  wrapper.vm.managedProperties[0].input = '8';
  wrapper.vm.updateEnvironment();
  await flushPromises();
  await wrapper.setProps({ propertySources: sources('8') });
  expect(wrapper.vm.error.message).toContain('503');
  expect(wrapper.vm.hasChangedProperty).toBe(true);
  wrapper.vm.updateEnvironment();
  await flushPromises();
  expect(update).toHaveBeenCalledTimes(2);
  expect(wrapper.vm.hasChangedProperty).toBe(false);
});

it('keeps queued changes on the instance and values selected at submission', async () => {
  const application = new Application(applications[0]);
  const instance = application.instances[0];
  const first =
    Promise.withResolvers<Awaited<ReturnType<typeof instance.setEnv>>>();
  const update = vi
    .spyOn(instance, 'setEnv')
    .mockReturnValueOnce(first.promise)
    .mockResolvedValue({} as never);
  const updateAll = vi
    .spyOn(application, 'setEnv')
    .mockResolvedValue({} as never);
  const wrapper = shallowMount(EnvironmentManager, {
    props: {
      application,
      instance,
      propertySources: [
        {
          name: 'manager',
          properties: {
            'pool.min': { value: '2' },
            'pool.max': { value: '8' },
          },
        },
      ],
    },
    global: { mocks: { $t: (key: string) => key } },
  });
  const [min, max] = wrapper.vm.managedProperties;
  min.input = '3';
  max.input = '10';
  wrapper.vm.updateEnvironment();
  expect(update).toHaveBeenCalledExactlyOnceWith('pool.min', '3');

  wrapper.vm.scope = 'application';
  max.input = '20';
  first.resolve({} as never);
  await flushPromises();

  expect(updateAll).not.toHaveBeenCalled();
  expect(update).toHaveBeenNthCalledWith(2, 'pool.max', '10');
  expect(max.status).toBeNull();
  expect(wrapper.emitted('update')).toHaveLength(1);
  wrapper.unmount();
});
