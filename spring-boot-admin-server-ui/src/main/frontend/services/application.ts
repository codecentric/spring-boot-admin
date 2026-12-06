/*
 * Copyright 2014-2020 the original author or authors.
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
import { AxiosInstance, AxiosResponse } from 'axios';
import { sortBy } from 'lodash-es';
import { Observable, from, switchMap } from 'rxjs';

import axios, {
  addLanguageHeaderInterceptor,
  redirectOn401,
} from '../utils/axios';
import loadEventSource from '../utils/eventsource';
import uri from '../utils/uri';
import Instance, { DOWN_STATES, UNKNOWN_STATES, UP_STATES } from './instance';

import { actuatorMimeTypes } from '@/services/spring-mime-types';

export const hasMatchingContentType = (
  contentType: string,
  compatibleContentTypes: Array<string>,
) =>
  Boolean(contentType) &&
  compatibleContentTypes.includes(contentType.replace(/;.*$/, ''));

export const convertBody = (responses: any[]) =>
  responses.map((res) => {
    if (
      res.body &&
      hasMatchingContentType(res.contentType, actuatorMimeTypes)
    ) {
      return {
        ...res,
        body: JSON.parse(res.body),
      };
    }
    return res;
  });

const checkInstanceResponses =
  (operation: string) =>
  (response: AxiosResponse<{ instanceId: string; status: number }[]>) => {
    const failed = response.data.filter(
      ({ status }) => status < 200 || status >= 300,
    );
    if (failed.length) {
      throw new Error(
        operation +
          ' failed on ' +
          failed
            .map(({ instanceId, status }) => `${instanceId} (HTTP ${status})`)
            .join(', '),
      );
    }
    return response;
  };

export const getStatusInfo = (applications: Application[]) => {
  const instances = applications.flatMap(
    (application) => application.instances,
  );

  const upCount = instances.filter((instance) =>
    UP_STATES.includes(instance.statusInfo.status),
  ).length;

  const downCount = instances.filter((instance) =>
    DOWN_STATES.includes(instance.statusInfo.status),
  ).length;

  const unknownCount = instances.filter((instance) =>
    UNKNOWN_STATES.includes(instance.statusInfo.status),
  ).length;

  return {
    upCount,
    downCount,
    unknownCount,
    allUp: upCount === instances.length,
    allDown: downCount === instances.length,
    allUnknown: unknownCount === instances.length,
    someUnknown: unknownCount > 0 && unknownCount < instances.length,
    someDown: downCount > 0 && downCount < instances.length,
  };
};

class Application {
  public readonly name: string;
  public readonly instances: Instance[];
  public readonly buildVersion? = {} as { value: string };
  public readonly status: string;
  public readonly statusTimestamp: string;

  private readonly axios: AxiosInstance;

  constructor({
    name,
    instances,
    ...application
  }: {
    name: string;
    instances: any[];
    [key: string]: any;
  }) {
    Object.assign(this, application);
    this.name = name;
    this.axios = axios.create({
      baseURL: uri`applications/${this.name}`,
      headers: {
        'X-SBA-REQUEST': true,
      },
    });
    this.axios.interceptors.request.use(addLanguageHeaderInterceptor);
    this.axios.interceptors.response.use(
      (response) => response,
      redirectOn401(),
    );
    this.instances = sortBy(
      instances.map(
        (i) => new Instance(i),
        [(instance) => instance.registration.healthUrl],
      ),
    );
  }

  get isUnregisterable() {
    return this.instances.some((i) => i.isUnregisterable);
  }

  get hasShutdownEndpoint() {
    return this.hasEndpoint('shutdown');
  }

  get hasRestartEndpoint() {
    return this.hasEndpoint('restart');
  }

  static async refreshApplications() {
    return axios.post('applications');
  }

  static async list() {
    return axios.get('applications', {
      headers: { Accept: 'application/json', 'X-SBA-REQUEST': true },
      transformResponse: Application._transformResponse,
    });
  }

  static getStream(): Observable<ApplicationStream | unknown> {
    return from(loadEventSource()).pipe(
      switchMap(
        (openEventSource) =>
          new Observable((observer) => {
            const eventSource = openEventSource('applications');
            eventSource.onmessage = (message) =>
              observer.next({
                ...message,
                data: Application._transformResponse(message.data),
              } as ApplicationStream);

            eventSource.onerror = (err) => observer.error(err);
            return () => eventSource.close();
          }),
      ),
    );
  }

  static _transformResponse(data: string) {
    if (!data) {
      return data;
    }
    const json = JSON.parse(data);
    if (json instanceof Array) {
      const applications = json.map((j) => new Application(j));
      return sortBy(applications, [(item) => item.name]);
    }
    return new Application(json);
  }

  filterInstances(predicate: (instance: Instance) => boolean) {
    return new Application({
      ...this,
      instances: this.instances.filter(predicate),
    });
  }

  hasEndpoint(endpointId: string): boolean {
    return this.instances.some((i) => i.hasEndpoint(endpointId));
  }

  findInstance(instanceId: string): Instance | undefined {
    return this.instances.find((instance) => instance.id === instanceId);
  }

  async unregister() {
    return this.axios.delete('', {
      headers: { Accept: 'application/json' },
    });
  }

  async fetchLoggers() {
    const responses = convertBody(
      (
        await this.axios.get(uri`actuator/loggers`, {
          headers: { Accept: actuatorMimeTypes.join(',') },
        })
      ).data,
    );
    return { responses };
  }

  async configureLogger(name: string, level: string | null) {
    const responses = (
      await this.axios.post(
        uri`actuator/loggers/${name}`,
        level === null ? {} : { configuredLevel: level },
        { headers: { 'Content-Type': 'application/json' } },
      )
    ).data;
    return { responses };
  }

  async setEnv(name: string, value: string) {
    return this.axios
      .post(
        uri`actuator/env`,
        { name, value },
        {
          headers: { 'Content-Type': 'application/json' },
        },
      )
      .then(checkInstanceResponses('Environment update'));
  }

  async resetEnv() {
    return this.axios
      .delete(uri`actuator/env`)
      .then(checkInstanceResponses('Environment reset'));
  }

  async refreshContext() {
    return this.axios.post(uri`actuator/refresh`);
  }

  async clearCaches() {
    return this.axios
      .delete(uri`actuator/caches`)
      .then(checkInstanceResponses('Cache eviction'));
  }

  async clearCache(name: string, cacheManager?: string) {
    return this.axios
      .delete(uri`actuator/caches/${name}`, {
        params: { cacheManager: cacheManager },
      })
      .then(checkInstanceResponses('Cache eviction'));
  }

  shutdown() {
    return this.axios
      .post(uri`actuator/shutdown`)
      .then(checkInstanceResponses(`Shutdown of ${this.name}`));
  }

  restart() {
    return this.axios
      .post(uri`actuator/restart`)
      .then(checkInstanceResponses(`Restart of ${this.name}`));
  }

  async writeMBeanAttribute(
    domain: string,
    mBean: string,
    attribute: string,
    value: any,
  ) {
    const body = {
      type: 'write',
      mbean: `${domain}:${mBean}`,
      attribute,
      value,
    };
    return this.axios.post(uri`actuator/jolokia`, body, {
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
    });
  }

  async invokeMBeanOperation(
    domain: string,
    mBean: string,
    operation: string,
    args: any[],
  ) {
    const body = {
      type: 'exec',
      mbean: `${domain}:${mBean}`,
      operation,
      arguments: args,
    };
    return this.axios.post(uri`actuator/jolokia`, body, {
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
    });
  }
}

export default Application;
