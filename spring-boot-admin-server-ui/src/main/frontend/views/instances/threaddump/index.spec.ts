import { fireEvent, screen, waitFor } from '@testing-library/vue';
import { HttpResponse, http } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { applications } from '@/mocks/applications/data';
import { server } from '@/mocks/server';
import Application from '@/services/application';
import { render } from '@/test-utils';
import ThreadDump from '@/views/instances/threaddump/index.vue';

vi.mock('@/sba-config', async () => {
  const sbaConfig: any = await vi.importActual('@/sba-config');
  return {
    default: {
      ...sbaConfig.default,
      uiSettings: {
        ...sbaConfig.default.uiSettings,
        pollTimer: {
          ...sbaConfig.default.uiSettings?.pollTimer,
          threaddump: 50,
        },
      },
    },
  };
});

const thread = (threadId: number, threadName: string) => ({
  threadId,
  threadName,
  threadState: 'RUNNABLE',
  stackTrace: [] as Array<{
    className: string;
    methodName: string;
    fileName: string;
    lineNumber: number;
  }>,
});

const renderedThreadNames = () =>
  screen
    .getAllByRole('row')
    .map((row) => row.querySelector('.threads__thread-name span:not([title])'))
    .filter(Boolean)
    .map((span) => span.textContent);

describe('ThreadDump', () => {
  let responses: Array<Array<ReturnType<typeof thread>>>;

  beforeEach(() => {
    let call = 0;
    server.use(
      http.get('/instances/:instanceId/actuator/threaddump', () => {
        const threads = responses[Math.min(call++, responses.length - 1)];
        return HttpResponse.json({ threads });
      }),
    );
  });

  const renderComponent = () => {
    const application = new Application(applications[0]);
    const instance = application.instances[0];
    return render(ThreadDump, { props: { instance } });
  };

  it('shows the final polling error and removes the loading spinner', async () => {
    server.use(
      http.get('/instances/:instanceId/actuator/threaddump', () =>
        HttpResponse.json({}, { status: 503 }),
      ),
    );

    renderComponent();

    expect(
      await screen.findByRole('alert', {}, { timeout: 4000 }),
    ).toHaveTextContent('503');
    expect(
      screen.queryByTestId('instance-section-loading-spinner'),
    ).not.toBeInTheDocument();
  });

  it('renders threads in the order returned by the endpoint', async () => {
    responses = [[thread(42, 'second'), thread(7, 'first')]];

    renderComponent();

    await waitFor(() =>
      expect(renderedThreadNames()).toEqual(['second', 'first']),
    );
  });

  it('follows the response order of subsequent polls', async () => {
    responses = [
      [thread(42, 'a'), thread(7, 'b')],
      [thread(42, 'a'), thread(13, 'c'), thread(7, 'b')],
    ];

    renderComponent();

    await waitFor(() => expect(renderedThreadNames()).toEqual(['a', 'c', 'b']));
  });

  it('shows the latest stack for a worker that stays runnable', async () => {
    const worker = (methodName: string) => ({
      ...thread(42, 'worker'),
      stackTrace: [
        {
          className: 'Orders',
          methodName,
          fileName: 'Orders.java',
          lineNumber: 5,
        },
      ],
    });
    responses = [[worker('read')]];
    renderComponent();
    await waitFor(() =>
      expect(document.querySelector('#thread-42 rect')).toBeTruthy(),
    );
    await fireEvent.click(document.querySelector('#thread-42 rect')!);
    expect(await screen.findByText('Orders.read(Orders.java:5)')).toBeVisible();
    responses = [[worker('process')]];
    expect(
      await screen.findByText('Orders.process(Orders.java:5)'),
    ).toBeVisible();
    expect(document.querySelectorAll('#thread-42 rect')).toHaveLength(1);
  });

  it('updates the name of a live thread without splitting its state', async () => {
    responses = [[thread(42, 'idle')]];
    renderComponent();
    await screen.findByText('idle');

    responses = [[thread(42, 'running job')]];
    await screen.findByText('running job');
    expect(document.querySelectorAll('#thread-42 rect')).toHaveLength(1);
  });

  it('starts a new timeline when a terminated thread id is reused', async () => {
    responses = [[thread(42, 'old worker')]];
    renderComponent();
    await waitFor(() =>
      expect(document.querySelector('#thread-42 rect')).toBeTruthy(),
    );
    await fireEvent.click(document.querySelector('#thread-42 rect')!);
    await screen.findByText('Thread Id');

    responses = [[]];
    await waitFor(() =>
      expect(
        document.querySelector('.threads__thread-name [title]'),
      ).toHaveAttribute('title', 'TERMINATED'),
    );
    responses = [[thread(42, 'new worker')]];

    await waitFor(() => expect(renderedThreadNames()).toEqual(['new worker']));
    expect(screen.queryByText('old worker')).toBeNull();
    expect(screen.queryByText('Thread Id')).toBeNull();
    await waitFor(() =>
      expect(document.querySelectorAll('#thread-42 rect')).toHaveLength(1),
    );
    await fireEvent.click(document.querySelector('#thread-42 rect')!);
    await screen.findByText('Thread Id');
  });

  it('moves terminated threads to the bottom', async () => {
    responses = [[thread(1, 'gone'), thread(2, 'alive')], [thread(2, 'alive')]];

    renderComponent();

    await waitFor(() =>
      expect(renderedThreadNames()).toEqual(['alive', 'gone']),
    );
    const terminatedRow = screen.getByText('gone').closest('tr');
    expect(terminatedRow.querySelector('[title]')).toHaveAttribute(
      'title',
      'TERMINATED',
    );
  });
});

it('waits for a fresh polling tick after a slow dump completes', async () => {
  vi.useFakeTimers();
  try {
    const instance = new Application(applications[0]).instances[0];
    const pending =
      Promise.withResolvers<
        Awaited<ReturnType<typeof instance.fetchThreaddump>>
      >();
    const fetch = vi
      .spyOn(instance, 'fetchThreaddump')
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue({ data: { threads: [] } } as never);
    const { unmount } = render(ThreadDump, { props: { instance } });
    await vi.advanceTimersByTimeAsync(225);
    expect(fetch).toHaveBeenCalledTimes(1);
    pending.resolve({ data: { threads: [] } } as Awaited<
      ReturnType<typeof instance.fetchThreaddump>
    >);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(25);
    expect(fetch).toHaveBeenCalledTimes(2);
    unmount();
  } finally {
    vi.useRealTimers();
  }
});
