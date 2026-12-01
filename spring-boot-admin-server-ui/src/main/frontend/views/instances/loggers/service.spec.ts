/*
 * Copyright 2014-2019 the original author or authors.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import { HttpResponse, http } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { ApplicationLoggers, InstanceLoggers } from './service';

import { server } from '@/mocks/server';
import Instance from '@/services/instance';

describe('InstanceLoggers', () => {
  const instance = new Instance({ id: 'test-1' });
  instance.configureLogger = vi.fn();

  const service = new InstanceLoggers(instance);

  it('should configure loggers', () => {
    service.configureLogger('ROOT', 'WARN');
    expect(instance.configureLogger).toHaveBeenCalledWith('ROOT', 'WARN');
  });

  it('should fetch loggers', async () => {
    server.use(
      http.get('*/loggers', async () => {
        return HttpResponse.json({
          groups: {
            sba: {
              members: [
                'de.codecentric.boot.admin.client',
                'de.codecentric.boot.admin.server',
              ],
            },
          },
          levels: ['TRACE', 'INFO', 'FATAL'],
          loggers: {
            ROOT: {
              configuredLevel: 'INFO',
              effectiveLevel: 'INFO',
            },
            'de.codecentric': {
              configuredLevel: null,
              effectiveLevel: 'INFO',
            },
          },
        });
      }),
      http.get('*/loggers/*', async () => {
        return HttpResponse.json({
          configuredLevel: 'INFO',
          effectiveLevel: 'INFO',
        });
      }),
    );

    const cfg = await service.fetchLoggers();

    expect(cfg).toEqual({
      errors: [],
      levels: ['TRACE', 'INFO', 'FATAL'],
      loggers: [
        {
          name: 'ROOT',
          level: [
            {
              instanceId: 'test-1',
              configuredLevel: 'INFO',
              effectiveLevel: 'INFO',
            },
          ],
        },
        {
          name: 'de.codecentric',
          level: [
            {
              instanceId: 'test-1',
              configuredLevel: null,
              effectiveLevel: 'INFO',
            },
          ],
        },
      ],
      groups: [
        {
          name: 'sba',
          level: [
            {
              instanceId: 'test-1',
              members: [
                'de.codecentric.boot.admin.client',
                'de.codecentric.boot.admin.server',
              ],
            },
          ],
        },
      ],
    });
  });
});

describe('ApplicationLoggers', () => {
  const application = {
    fetchLoggers: vi.fn(),
    configureLogger: vi.fn(),
  };
  const service = new ApplicationLoggers(application);

  it('exposes a logging group only when every target reports it', async () => {
    const responses = [
      {
        instanceId: 'east',
        status: 200,
        body: {
          levels: ['INFO'],
          loggers: {},
          groups: {
            sql: { configuredLevel: 'INFO', members: ['org.hibernate.SQL'] },
            canary: { members: ['com.example'] },
          },
        },
      },
      {
        instanceId: 'west',
        status: 200,
        body: {
          levels: ['DEBUG'],
          loggers: {},
          groups: {
            sql: { configuredLevel: 'DEBUG', members: ['org.hibernate.SQL'] },
          },
        },
      },
    ];
    application.fetchLoggers.mockResolvedValue({ responses });
    const { groups } = await service.fetchLoggers();
    expect(groups).toEqual([
      {
        name: 'sql',
        level: [
          { instanceId: 'east', ...responses[0].body.groups.sql },
          { instanceId: 'west', ...responses[1].body.groups.sql },
        ],
      },
    ]);
    application.fetchLoggers.mockResolvedValue({
      responses: [...responses, { instanceId: 'north', status: 503 }],
    });
    expect((await service.fetchLoggers()).groups).toEqual([]);
  });

  it('configures the logger on all instances', async () => {
    application.configureLogger.mockResolvedValue({
      responses: [
        { instanceId: 'first', status: 204 },
        { instanceId: 'second', status: 204 },
      ],
    });
    await service.configureLogger('ROOT', 'WARN');
    expect(application.configureLogger).toHaveBeenCalledWith('ROOT', 'WARN');
  });

  it('reports the instance that rejected a log level change', async () => {
    application.configureLogger.mockResolvedValue({
      responses: [
        { instanceId: 'first', status: 204 },
        { instanceId: 'second', status: 503 },
      ],
    });

    await expect(service.configureLogger('ROOT', 'WARN')).rejects.toThrow(
      /second.*503/,
    );
  });

  it('propagates a failed request to the loggers view', async () => {
    const error = new Error('Connection lost');
    application.fetchLoggers.mockRejectedValueOnce(error);
    application.configureLogger.mockRejectedValueOnce(error);

    await expect(service.fetchLoggers()).rejects.toBe(error);
    await expect(service.configureLogger('ROOT', 'WARN')).rejects.toBe(error);
  });

  it('should fetch loggers', async () => {
    application.fetchLoggers.mockReturnValue(
      Promise.resolve({
        responses: [
          {
            instanceId: 'test-1',
            status: 200,
            body: {
              levels: ['TRACE', 'FATAL'],
              loggers: {
                ROOT: {
                  configuredLevel: 'INFO',
                  effectiveLevel: 'INFO',
                },
                'de.codecentric': {
                  configuredLevel: null,
                  effectiveLevel: 'INFO',
                },
              },
            },
          },
          {
            instanceId: 'test-2',
            status: 200,
            body: {
              levels: ['INFO'],
              loggers: {
                ROOT: {
                  configuredLevel: 'INFO',
                  effectiveLevel: 'INFO',
                },
                'de.codecentric': {
                  configuredLevel: 'WARN',
                  effectiveLevel: 'WARN',
                },
              },
            },
          },
        ],
      }),
    );

    const cfg = await service.fetchLoggers();

    expect(cfg).toEqual({
      errors: [],
      levels: ['TRACE', 'FATAL', 'INFO'],
      groups: [],
      loggers: [
        {
          name: 'ROOT',
          level: [
            {
              instanceId: 'test-1',
              configuredLevel: 'INFO',
              effectiveLevel: 'INFO',
            },
            {
              instanceId: 'test-2',
              configuredLevel: 'INFO',
              effectiveLevel: 'INFO',
            },
          ],
        },
        {
          name: 'de.codecentric',
          level: [
            {
              instanceId: 'test-1',
              configuredLevel: null,
              effectiveLevel: 'INFO',
            },
            {
              instanceId: 'test-2',
              configuredLevel: 'WARN',
              effectiveLevel: 'WARN',
            },
          ],
        },
      ],
    });
  });
});
