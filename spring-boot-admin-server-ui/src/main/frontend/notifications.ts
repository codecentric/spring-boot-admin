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
import { groupBy, values } from 'lodash-es';
import { Subject, bufferTime, filter } from 'rxjs';

import { HealthStatus } from './HealthStatus';
import sbaConfig from './sba-config';
import Application from './services/application';
import uri from './utils/uri';

let granted = false;

type BrowserNotificationOptions = NotificationOptions & {
  timeout?: number;
  url?: string;
};

export const buildInstanceDetailsUrl = (instanceId: string) =>
  new URL(uri`instances/${instanceId}/details`, document.baseURI).href;

export const findChangedInstanceId = (
  application: Application,
  oldApplication: Application,
) => {
  const changedInstanceIds = application.instances
    .filter((instance) => {
      const oldInstance = oldApplication.findInstance(instance.id);
      return (
        oldInstance &&
        oldInstance.statusInfo.status !== instance.statusInfo.status
      );
    })
    .map((instance) => instance.id);

  if (changedInstanceIds.length === 1) {
    return changedInstanceIds[0];
  }
  if (application.instances.length === 1) {
    return application.instances[0].id;
  }
  return undefined;
};

const getNotificationTimeout = () =>
  sbaConfig.uiSettings.browserNotificationTimeout ?? 5000;

const requestPermissions = async () => {
  if ('Notification' in window) {
    granted = window.Notification.permission === 'granted';
    if (!granted && window.Notification.permission !== 'denied') {
      const permission = await window.Notification.requestPermission();

      granted = permission === 'granted';
    }
  }
};

const notifyForSingleChange = (application, oldApplication) => {
  const instanceId = findChangedInstanceId(application, oldApplication);
  const url = instanceId ? buildInstanceDetailsUrl(instanceId) : undefined;

  return createNotification(
    `${application.name} is now ${application.status}`,
    {
      tag: `${application.name}-${application.status}`,
      lang: 'en',
      body: `was ${oldApplication.status}.`,
      icon:
        application.status === HealthStatus.UP
          ? sbaConfig.uiSettings.favicon
          : sbaConfig.uiSettings.faviconDanger,
      renotify: true,
      timeout: getNotificationTimeout(),
      url,
    },
  );
};

const notifyForBulkChange = ({ count, status, oldStatus }) => {
  return createNotification(`${count} applications are now ${status}`, {
    lang: 'en',
    body: `was ${oldStatus}.`,
    icon:
      status === HealthStatus.UP
        ? sbaConfig.uiSettings.favicon
        : sbaConfig.uiSettings.faviconDanger,
    timeout: getNotificationTimeout(),
  });
};

const createNotification = (title, options: BrowserNotificationOptions) => {
  if (granted) {
    const { timeout = 0, url, ...notificationOptions } = options;
    const notification = new window.Notification(title, {
      ...notificationOptions,
      // Keep visible until the user dismisses when timeout is <= 0
      requireInteraction: timeout <= 0,
    });
    if (url) {
      notification.onclick = () => {
        window.focus();
        window.open(url, '_self');
      };
    }
    if (timeout > 0) {
      notification.onshow = () =>
        setTimeout(() => notification.close(), timeout);
    }
  }
};

export default {
  install: ({ applicationStore }) => {
    requestPermissions();

    const queue = new Subject();
    queue
      .pipe(
        bufferTime(1000),
        filter((n) => n.length > 0),
      )
      .subscribe({
        next: (events) => {
          const groupedByChange = groupBy(
            events,
            (event) =>
              `${event.oldApplication.status}-${event.application.status}`,
          );
          for (const eventsPerChange of values(groupedByChange)) {
            if (eventsPerChange.length <= 5) {
              eventsPerChange.forEach((event) => {
                notifyForSingleChange(event.application, event.oldApplication);
              });
            } else {
              notifyForBulkChange({
                status: eventsPerChange[0].application.status,
                oldStatus: eventsPerChange[0].oldApplication.status,
                count: events.length,
              });
            }
          }
        },
      });

    applicationStore.addEventListener(
      'updated',
      (application, oldApplication) => {
        if (application.status !== oldApplication.status) {
          queue.next({ application, oldApplication });
        }
      },
    );
  },
};
