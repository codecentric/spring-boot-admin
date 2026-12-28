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
import {
  Subscription,
  bufferTime,
  concat,
  defer,
  delay,
  filter,
  ignoreElements,
  map,
  retryWhen,
  tap,
} from 'rxjs';

import Application from './services/application';

export const findInstance = (
  applications: Application[],
  instanceId: string,
) => {
  for (const application of applications) {
    const instance = application.findInstance(instanceId);
    if (instance) {
      return instance;
    }
  }
  return undefined;
};

export const findApplicationForInstance = (
  applications: Application[],
  instanceId: string,
) => {
  return applications.find((application) =>
    Boolean(application.findInstance(instanceId)),
  );
};

type NoopListener = () => void;
type ApplicationAddedListener = (newApplications: Application[]) => void;
type ApplicationStoreListener = NoopListener | ApplicationAddedListener;

export default class ApplicationStore {
  private _listeners: { [p: string]: Array<ApplicationStoreListener> } = {};
  private _applications: Map<string, Application> = new Map();
  private applications: Application[] = [];
  private subscription: Subscription = null;
  private reloadChanges: Set<string> | null = null;

  addEventListener(type: string, listener: ApplicationStoreListener) {
    if (type in this._listeners) {
      this._listeners[type].push(listener);
    } else {
      this._listeners[type] = [listener];
    }
  }

  removeEventListener(type: string, listener: ApplicationStoreListener) {
    if (!(type in this._listeners)) {
      return;
    }

    const idx = this._listeners[type].indexOf(listener);
    if (idx >= 0) {
      this._listeners[type].splice(idx, 1);
    }
  }

  _dispatchEvent(type: string, ...args: any[]) {
    if (!(type in this._listeners)) {
      return;
    }
    this._listeners[type].forEach((listener) => listener.call(this, ...args));
  }

  start() {
    // Do not resubscribe when already started
    if (this.subscription !== null) {
      return;
    }
    const list = defer(() => Application.list()).pipe(
      tap(({ data }) => {
        this.reloadChanges = null;
        this._dispatchEvent('connected');
        this.replaceApplications(data);
      }),
      ignoreElements(),
    );
    const stream = Application.getStream().pipe(
      map((message) => message.data),
      bufferTime(250),
      filter((updates) => updates.length > 0),
      tap((updates) => this.updateApplications(updates)),
    );

    this.subscription = concat(list, stream)
      .pipe(
        retryWhen((errors) =>
          errors.pipe(
            tap((error) => this._dispatchEvent('error', error)),
            delay(5000),
          ),
        ),
      )
      .subscribe();
  }

  async reload() {
    // Keep the stream open and let live updates win over the in-flight snapshot.
    const changes = new Set<string>();
    this.reloadChanges = changes;
    try {
      const { data } = await Application.list();
      if (this.reloadChanges === changes) {
        this.replaceApplications(data, changes);
      }
    } finally {
      if (this.reloadChanges === changes) {
        this.reloadChanges = null;
      }
    }
  }

  private replaceApplications(
    applications: Application[],
    changes?: Set<string>,
  ) {
    const names = new Set(applications.map((application) => application.name));
    for (const [name, application] of this._applications) {
      if (!names.has(name) && !changes?.has(name)) {
        this._applications.delete(name);
        this._dispatchEvent('removed', application);
      }
    }
    this.updateApplications(
      changes
        ? applications.filter((app) => !changes.has(app.name))
        : applications,
    );
  }

  updateApplications(applications: Application[]) {
    applications.forEach((a) => this.updateApplication(a));
    this.applications = [...this._applications.values()];
    this._dispatchEvent('changed', this.applications);
  }

  updateApplication(application: Application) {
    this.reloadChanges?.add(application.name);
    const oldApplication = this._applications.get(application.name);
    if (!oldApplication && application.instances.length > 0) {
      this._applications.set(application.name, application);
      this._dispatchEvent('added', application);
    } else if (oldApplication && application.instances.length > 0) {
      this._applications.set(application.name, application);
      this._dispatchEvent('updated', application, oldApplication);
    } else if (oldApplication && application.instances.length <= 0) {
      this._applications.delete(application.name);
      this._dispatchEvent('removed', oldApplication);
    }
  }

  stop() {
    this.reloadChanges = null;
    if (this.subscription && !this.subscription.closed) {
      try {
        this.subscription.unsubscribe();
      } finally {
        this.subscription = null;
      }
    }
  }

  findApplicationByInstanceId(instanceId: string) {
    return findApplicationForInstance(this.applications, instanceId);
  }
}
