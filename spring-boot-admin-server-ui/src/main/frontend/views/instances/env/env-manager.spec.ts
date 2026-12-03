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
