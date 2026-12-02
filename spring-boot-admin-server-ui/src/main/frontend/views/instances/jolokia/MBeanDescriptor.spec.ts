import { expect, it } from 'vitest';

import { MBeanDescriptor } from './MBeanDescriptor';

it('keeps separators and escaped quotes inside an ObjectName property value', () => {
  const raw = String.raw`type=ThreadPool,name="http,nio=8080",worker="pool\"A,B",state=active`;
  const descriptor = MBeanDescriptor.parse(raw);
  expect(descriptor.attributes).toEqual([
    { name: 'type', value: 'ThreadPool' },
    { name: 'name', value: '"http,nio=8080"' },
    { name: 'worker', value: String.raw`"pool\"A,B"` },
    { name: 'state', value: 'active' },
  ]);
});
