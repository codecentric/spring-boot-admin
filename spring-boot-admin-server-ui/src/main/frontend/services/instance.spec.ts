import { AxiosError } from 'axios';
import { HttpResponse, http } from 'msw';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it, test, vi } from 'vitest';

import { server } from '@/mocks/server';
import Instance from '@/services/instance';

const { useSbaConfig } = vi.hoisted(() => ({
  useSbaConfig: vi.fn().mockReturnValue(true),
}));

vi.mock('@/sba-config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/sba-config')>()),
  useSbaConfig,
}));

describe('startup timeline', () => {
  const instance = new Instance({
    id: 'orders-1',
    registration: {
      name: 'orders',
      healthUrl: 'http://localhost/health',
      source: 'http-api',
    },
  });
  it('reads a snapshot when OPTIONS does not advertise GET', async () => {
    const drain = vi.fn(() => HttpResponse.json({ drained: true }));
    server.use(
      http.options(
        '*/actuator/startup',
        () => new HttpResponse(null, { status: 204 }),
      ),
      http.get('*/actuator/startup', () =>
        HttpResponse.json({ snapshot: true }),
      ),
      http.post('*/actuator/startup', drain),
    );
    expect((await instance.fetchStartup()).data).toEqual({ snapshot: true });
    expect(drain).not.toHaveBeenCalled();
  });
  it('supports a legacy POST-only endpoint', async () => {
    server.use(
      http.get(
        '*/actuator/startup',
        () => new HttpResponse(null, { status: 405 }),
      ),
      http.post('*/actuator/startup', () =>
        HttpResponse.json({ legacy: true }),
      ),
    );
    expect((await instance.fetchStartup()).data).toEqual({ legacy: true });
  });
  it('propagates a failed snapshot without draining', async () => {
    const drain = vi.fn(() => HttpResponse.json({}));
    server.use(
      http.get(
        '*/actuator/startup',
        () => new HttpResponse(null, { status: 503 }),
      ),
      http.post('*/actuator/startup', drain),
    );
    await expect(instance.fetchStartup()).rejects.toMatchObject({
      response: { status: 503 },
    });
    expect(drain).not.toHaveBeenCalled();
  });
});

describe('Instance', () => {
  test.each`
    hideInstanceUrl | metadataHideUrl | expectUrlToBeShownOnUI
    ${false}        | ${'true'}       | ${false}
    ${false}        | ${'false'}      | ${true}
    ${false}        | ${undefined}    | ${true}
    ${true}         | ${'true'}       | ${false}
    ${true}         | ${'false'}      | ${false}
  `(
    'showUrl when hideInstanceUrl=$hideInstanceUrl and metadataHideUrl=$metadataHideUrl should return $expectUrlToBeShownOnUI',
    ({ hideInstanceUrl, metadataHideUrl, expectUrlToBeShownOnUI }) => {
      useSbaConfig.mockReturnValue({
        uiSettings: {
          hideInstanceUrl,
        },
      });

      const instance = new Instance({
        id: 'id',
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-expect-error
        registration: {
          metadata: {
            ['hide-url']: metadataHideUrl,
          },
        },
      });

      expect(instance.showUrl()).toEqual(expectUrlToBeShownOnUI);
    },
  );

  describe('metric index requests', () => {
    const createInstance = () =>
      new Instance({
        id: 'metrics-test',
        registration: { name: 'test', healthUrl: '', source: '' },
      });
    const indexUrl = '/instances/metrics-test/actuator/metrics';

    it('loads the index once for concurrent memory readings', async () => {
      const names = [
        'jvm.memory.max',
        'jvm.memory.used',
        'jvm.memory.committed',
      ];
      const index = vi.fn(() => HttpResponse.json({ names }));
      server.use(
        http.get(indexUrl, index),
        http.get(indexUrl + '/:name', ({ params }) =>
          HttpResponse.json({ name: params.name }),
        ),
      );

      const instance = createInstance();
      const readings = await Promise.all(
        names.map((name) => instance.fetchMetric(name, { area: 'heap' })),
      );

      expect(readings.map((reading) => reading.data.name)).toEqual(names);
      expect(index).toHaveBeenCalledTimes(1);
    });

    it('can refresh the index after a failed request and after a successful one', async () => {
      const instance = createInstance();
      const index = vi
        .fn()
        .mockImplementationOnce(() => new HttpResponse(null, { status: 503 }))
        .mockImplementationOnce(() => HttpResponse.json({ names: ['a'] }))
        .mockImplementationOnce(() => HttpResponse.json({ names: ['a', 'b'] }));
      server.use(http.get(indexUrl, index));

      await expect(instance.fetchMetrics()).rejects.toThrow();
      await instance.fetchMetrics();
      expect(instance.availableMetrics).toEqual(['a']);
      await instance.fetchMetrics();
      expect(instance.availableMetrics).toEqual(['a', 'b']);
    });
  });

  describe('fetchMetric', () => {
    const instance = new Instance({
      id: 'test-id',
      registration: {
        name: 'test',
        healthUrl: '',
        source: '',
      },
      availableMetrics: ['test.metric', 'cache.size', 'cache.gets'],
    });
    test('should pass suppressToast option to axios config', async () => {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-expect-error
      // Spy on axios.get
      const axiosGetSpy = vi.spyOn(instance.axios, 'get');

      // Mock the axios request
      axiosGetSpy.mockResolvedValue({
        data: {
          measurements: [{ value: 42 }],
        },
      });

      await instance.fetchMetric(
        'test.metric',
        { tag: 'value' },
        {
          suppressToast: true,
        },
      );

      // Verify suppressToast was passed in config
      expect(axiosGetSpy).toHaveBeenCalledWith(
        expect.stringContaining('actuator/metrics/test.metric'),
        expect.objectContaining({
          suppressToast: true,
        }),
      );
    });

    test('should work without options parameter for backward compatibility', async () => {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-expect-error
      const axiosGetSpy = vi.spyOn(instance.axios, 'get');

      axiosGetSpy.mockResolvedValue({
        data: {
          measurements: [{ value: 42 }],
        },
      });

      await instance.fetchMetric('test.metric', { tag: 'value' });

      // Verify it was called without suppressToast
      expect(axiosGetSpy).toHaveBeenCalledWith(
        expect.stringContaining('actuator/metrics/test.metric'),
        expect.objectContaining({
          suppressToast: undefined,
        }),
      );
    });

    test('should pass suppressToast=false when explicitly set to false', async () => {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-expect-error
      const axiosGetSpy = vi.spyOn(instance.axios, 'get');

      axiosGetSpy.mockResolvedValue({
        data: {
          measurements: [{ value: 42 }],
        },
      });

      await instance.fetchMetric(
        'test.metric',
        { tag: 'value' },
        {
          suppressToast: false,
        },
      );

      expect(axiosGetSpy).toHaveBeenCalledWith(
        expect.stringContaining('actuator/metrics/test.metric'),
        expect.objectContaining({
          suppressToast: false,
        }),
      );
    });

    test('should include tags in request parameters', async () => {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-expect-error
      const axiosGetSpy = vi.spyOn(instance.axios, 'get');

      axiosGetSpy.mockResolvedValue({
        data: {
          measurements: [{ value: 42 }],
        },
      });

      await instance.fetchMetric('cache.gets', {
        name: 'my-cache',
        result: 'hit',
      });

      const callArgs = axiosGetSpy.mock.calls[0];
      const params = callArgs[1]?.params as URLSearchParams;

      expect(params).toBeInstanceOf(URLSearchParams);
      expect(params.getAll('tag')).toContain('name:my-cache');
      expect(params.getAll('tag')).toContain('result:hit');
    });

    test('should pass suppressToast function to axios config', async () => {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-expect-error
      const axiosGetSpy = vi.spyOn(instance.axios, 'get');

      axiosGetSpy.mockResolvedValue({
        data: {
          measurements: [{ value: 42 }],
        },
      });

      const suppressFn = (err: AxiosError) => err.response?.status === 404;
      await instance.fetchMetric(
        'cache.size',
        {},
        { suppressToast: suppressFn },
      );

      expect(axiosGetSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ suppressToast: suppressFn }),
      );
    });
  });

  describe('streamLogFile', () => {
    const instance = new Instance({
      id: 'test-id',
      registration: {
        name: 'test',
        healthUrl: '',
        source: '',
      },
    });

    it('should handle single JSON log line correctly', async () => {
      const payload = '{"foo":"bar"}\n';
      server.use(
        http.get(
          '/instances/:instanceId/actuator/logfile',
          () =>
            // As per Spring Boot definition: https://docs.spring.io/spring-boot/api/rest/actuator/logfile.html
            new Response(payload, {
              headers: {
                'Accept-Ranges': 'bytes',
                'Content-Type': 'text/plain;charset=UTF-8',
                'Content-Length': payload.length.toString(),
              },
            }),
        ),
      );

      const source = instance.streamLogfile(0);
      const { addendum } = await firstValueFrom(source);

      expect(addendum).toEqual(payload);
    });
  });
});

it('keeps actuator 401s local and redirects on an Admin API 401', async () => {
  const instance = new Instance({
    id: 'orders-1',
    registration: {
      name: 'orders',
      healthUrl: 'http://localhost/health',
      source: 'http-api',
    },
  });
  const location = Object.getOwnPropertyDescriptor(window, 'location')!;
  const assign = vi.fn();
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...window.location, assign },
  });
  try {
    server.use(
      http.get(
        '*/actuator/info',
        () => new HttpResponse(null, { status: 401 }),
      ),
      http.delete(
        '*/instances/orders-1',
        () => new HttpResponse(null, { status: 401 }),
      ),
    );
    await expect(instance.fetchInfo()).rejects.toMatchObject({
      response: { status: 401 },
    });
    expect(assign).not.toHaveBeenCalled();
    await expect(instance.unregister()).rejects.toMatchObject({
      response: { status: 401 },
    });
    expect(assign).toHaveBeenCalledOnce();
  } finally {
    Object.defineProperty(window, 'location', location);
  }
});
