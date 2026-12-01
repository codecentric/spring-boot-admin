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
import { StartupActuatorEventTree } from '@/services/startup-activator-tree';
import { parse, toMilliseconds } from '@/utils/iso8601-duration';

const regex = new RegExp('([^=\\s]*)=\\[([^\\]]*)\\]', 'gi');

function mapDuration(duration) {
  if (typeof duration === 'string') {
    return toMilliseconds(parse(duration));
  } else if (!isNaN(Number.parseFloat(duration))) {
    return toMilliseconds(duration);
  } else {
    return -1;
  }
}

export const StartupActuatorService = {
  parseAsTree(data) {
    const events = (data.timeline.events || []).sort(
      (a, b) => a.startupStep.id - b.startupStep.id,
    );
    const byId = new Map<number, (typeof events)[number]>();
    for (const event of events) {
      const step = event.startupStep;
      byId.set(step.id, event);
      step.children = [];
      step.tags = step.tags.map(this.parseTag);
      event.duration = mapDuration(event.duration);
    }

    const pending = [];
    for (const event of events) {
      const step = event.startupStep;
      step.parent = byId.get(step.parentId);
      if (step.parent) {
        step.parent.startupStep.children.push(event);
      } else {
        step.depth = 0;
        pending.push(event);
      }
    }

    while (pending.length) {
      const { startupStep } = pending.pop();
      for (const child of startupStep.children) {
        child.startupStep.depth = startupStep.depth + 1;
        pending.push(child);
      }
    }

    return new StartupActuatorEventTree(events);
  },
  getById(events, id) {
    return (events || []).find((event) => event.startupStep.id === id);
  },
  getByParentId(events, id) {
    return (events || []).filter((event) => event.startupStep.parentId === id);
  },
  parseTag(param) {
    if (param.key === 'event') {
      const parsed = {};
      parsed['eventName'] = param.value.split(':')[0];

      const matcher = param.value.matchAll(regex);
      for (const match of matcher) {
        parsed[match[1]] = match[2].split(',').map((s) => s.trim());
      }
      param.parsed = parsed;
    }

    return param;
  },
};
