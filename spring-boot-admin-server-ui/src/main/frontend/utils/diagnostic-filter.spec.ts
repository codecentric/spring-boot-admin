import { describe, expect, it } from 'vitest';

import Beans from '@/views/instances/beans/index.vue';
import Conditions from '@/views/instances/conditions/index.vue';
import SbomList from '@/views/instances/dependencies/SbomList.vue';

describe.each([
  ['beans', Beans],
  ['conditions', Conditions],
  ['SBOM components', SbomList],
] as const)('%s search', (_name, view) => {
  it('keeps filtering while a regular expression is being typed', () => {
    const match = (filter: string) => view.methods.getFilterFn.call({ filter });
    expect(match('[')({ name: 'worker[0]' })).toBeTruthy();
    expect(match('[')({ name: 'worker' })).toBeFalsy();
    expect(match('worker[0-9]+')({ name: 'Worker12' })).toBeTruthy();
  });
});
