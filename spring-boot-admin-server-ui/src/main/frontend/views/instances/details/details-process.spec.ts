import { screen } from '@testing-library/vue';
import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { applications } from '@/mocks/applications/data';
import sbaConfig from '@/sba-config';
import Application from '@/services/application';
import { render } from '@/test-utils';
import DetailsProcess from '@/views/instances/details/details-process.vue';

describe('DetailsProcess polling lifecycle', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const createInstance = () => {
    const instance = new Application(applications[0]).instances[0];
    vi.spyOn(instance, 'fetchEnv').mockResolvedValue({
      data: { property: { value: 42 } },
    } as any);
    vi.spyOn(instance, 'fetchMetric').mockResolvedValue({
      data: { measurements: [{ value: 1 }], baseUnit: 'seconds' },
    } as any);
    vi.spyOn(instance, 'fetchInfo').mockResolvedValue({ data: {} } as any);
    return instance;
  };

  it('can unmount before the initial requests complete', async () => {
    const instance = createInstance();
    let resolveInfo!: (value: any) => void;
    vi.mocked(instance.fetchInfo).mockReturnValue(
      new Promise((resolve) => (resolveInfo = resolve)),
    );
    const onError = vi.fn();
    const { unmount } = render(DetailsProcess, {
      props: { instance },
      global: { config: { errorHandler: onError } },
    });

    unmount();
    resolveInfo({ data: {} });
    await flushPromises();
    expect(onError).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(
      sbaConfig.uiSettings.pollTimer.process * 2,
    );
    expect(instance.fetchMetric).not.toHaveBeenCalledWith('process.cpu.usage');
    expect(instance.fetchMetric).not.toHaveBeenCalledWith('system.cpu.usage');
  });

  it('does not start polling when a pending initial request fails after unmount', async () => {
    const instance = createInstance();
    let rejectInfo!: (reason: Error) => void;
    vi.mocked(instance.fetchInfo).mockReturnValue(
      new Promise((_, reject) => (rejectInfo = reject)),
    );
    const onError = vi.fn();
    const { unmount } = render(DetailsProcess, {
      props: { instance },
      global: { config: { errorHandler: onError } },
    });

    unmount();
    rejectInfo(new Error('Instance unavailable'));
    await flushPromises();
    await vi.advanceTimersByTimeAsync(
      sbaConfig.uiSettings.pollTimer.process * 2,
    );

    expect(instance.fetchMetric).not.toHaveBeenCalledWith('process.cpu.usage');
    expect(instance.fetchMetric).not.toHaveBeenCalledWith('system.cpu.usage');
    expect(onError).not.toHaveBeenCalled();
  });

  it('keeps process info and genuine zero readings when other meters are disabled', async () => {
    const instance = createInstance();
    vi.mocked(instance.fetchInfo).mockResolvedValue({
      data: { process: { pid: 4312, owner: 'orders' } },
    } as any);
    vi.mocked(instance.fetchMetric).mockImplementation(async (name) => {
      if (name === 'process.uptime' || name === 'system.cpu.usage')
        return undefined;
      return {
        data: {
          measurements: [{ value: name === 'process.cpu.usage' ? 0 : 4 }],
        },
      } as any;
    });
    render(DetailsProcess, { props: { instance } });
    await flushPromises();
    await vi.advanceTimersByTimeAsync(0);
    expect(screen.getByText('orders')).toBeVisible();
    expect(screen.getByText('4')).toBeVisible();
    expect(
      screen
        .getByText('instances.details.process.process_cpu_usage')
        .closest('dl'),
    ).toHaveTextContent('0%');
    expect(
      screen
        .getByText('instances.details.process.system_cpu_usage')
        .closest('dl'),
    ).toHaveTextContent('-');
  });

  it('resets the displayed uptime when a process restarts under the same instance id', async () => {
    const instance = createInstance();
    let uptime = 3600;
    vi.mocked(instance.fetchMetric).mockImplementation(
      async (name) =>
        ({
          data: {
            baseUnit: 'seconds',
            measurements: [{ value: name === 'process.uptime' ? uptime : 1 }],
          },
        }) as any,
    );
    const { unmount } = render(DetailsProcess, { props: { instance } });
    await flushPromises();
    await vi.advanceTimersByTimeAsync(1000);
    expect(screen.getAllByText('0d 1h 0m 1s').length).toBeGreaterThan(0);

    uptime = 3;
    await vi.advanceTimersByTimeAsync(59000);
    expect(screen.getAllByText('0d 0h 0m 3s').length).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(screen.getAllByText('0d 0h 0m 4s').length).toBeGreaterThan(0);

    unmount();
    await vi.advanceTimersByTimeAsync(60000);
    expect(
      vi
        .mocked(instance.fetchMetric)
        .mock.calls.filter(([name]) => name === 'process.uptime'),
    ).toHaveLength(2);
  });

  it('starts counting from a zero uptime sample', async () => {
    const instance = createInstance();
    vi.mocked(instance.fetchMetric).mockResolvedValueOnce({
      data: { measurements: [{ value: 0 }], baseUnit: 'seconds' },
    } as any);
    render(DetailsProcess, { props: { instance } });
    await flushPromises();
    await vi.advanceTimersByTimeAsync(1000);

    expect(screen.getAllByText('0d 0h 0m 1s').length).toBeGreaterThan(0);
  });

  it('recovers from a failed uptime sample without reopening the page', async () => {
    const instance = createInstance();
    vi.mocked(instance.fetchMetric).mockRejectedValueOnce(
      new Error('uptime unavailable'),
    );
    render(DetailsProcess, { props: { instance } });
    await flushPromises();
    expect(screen.getByRole('alert')).toHaveTextContent('uptime unavailable');

    await vi.advanceTimersByTimeAsync(60000);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getAllByText('0d 0h 0m 1s').length).toBeGreaterThan(0);
  });

  it('polls after initialization and stops on unmount', async () => {
    const instance = createInstance();
    const { unmount } = render(DetailsProcess, { props: { instance } });
    await flushPromises();
    await vi.advanceTimersByTimeAsync(0);
    expect(instance.fetchMetric).toHaveBeenCalledWith('process.cpu.usage');
    expect(instance.fetchMetric).toHaveBeenCalledWith('system.cpu.usage');

    const callsBeforeUnmount = vi.mocked(instance.fetchMetric).mock.calls
      .length;
    unmount();
    await vi.advanceTimersByTimeAsync(
      sbaConfig.uiSettings.pollTimer.process * 2,
    );
    expect(instance.fetchMetric).toHaveBeenCalledTimes(callsBeforeUnmount);
  });
});
