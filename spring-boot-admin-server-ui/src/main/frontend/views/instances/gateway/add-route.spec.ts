import { fireEvent, screen, waitFor } from '@testing-library/vue';
import { expect, it, vi } from 'vitest';

import AddRoute from './add-route.vue';

import Instance from '@/services/instance';
import { render } from '@/test-utils';

async function fillRoute(instance: Instance) {
  const { container } = render(AddRoute, { props: { instance } });
  await fireEvent.update(container.querySelector('#routeId')!, 'orders');
  await fireEvent.update(container.querySelector('#routeUri')!, 'lb://orders');
  await fireEvent.update(container.querySelector('#predicates')!, '[]');
  return container;
}

it.each(['predicates', 'filters'])(
  'allows invalid %s JSON to be corrected before submitting',
  async (field) => {
    const instance = new Instance({ id: 'one' });
    instance.addGatewayRoute = vi.fn().mockResolvedValue({});
    const form = await fillRoute(instance);
    const input = form.querySelector('#' + field)!;
    const submit = screen.getByRole('button');

    await fireEvent.update(input, '[');
    await fireEvent.click(submit);
    expect(
      screen.getByText('instances.gateway.route.adding_failed'),
    ).toBeVisible();
    expect(instance.addGatewayRoute).not.toHaveBeenCalled();

    await fireEvent.update(input, '[]');
    await fireEvent.click(submit);
    expect(instance.addGatewayRoute).toHaveBeenCalledWith({
      id: 'orders',
      uri: 'lb://orders',
      predicates: [],
      filters: [],
      order: 0,
    });
    await waitFor(() =>
      expect(
        screen.queryByText('instances.gateway.route.adding_failed'),
      ).toBeNull(),
    );
  },
);

it('prevents duplicate submissions and allows a retry after a failed save', async () => {
  const pending = Promise.withResolvers();
  const instance = new Instance({ id: 'one' });
  instance.addGatewayRoute = vi
    .fn()
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValue({});
  await fillRoute(instance);
  const submit = screen.getByRole('button');

  await fireEvent.click(submit);
  expect(submit).toBeDisabled();
  pending.reject(new Error('route unavailable'));
  await screen.findByText('route unavailable');
  expect(submit).toBeEnabled();
  await fireEvent.click(submit);
  expect(instance.addGatewayRoute).toHaveBeenCalledTimes(2);
});
