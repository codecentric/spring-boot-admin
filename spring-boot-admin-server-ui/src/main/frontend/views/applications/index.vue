<!--
  - Copyright 2014-2024 the original author or authors.
  -
  - Licensed under the Apache License, Version 2.0 (the "License");
  - you may not use this file except in compliance with the License.
  - You may obtain a copy of the License at
  -
  -     http://www.apache.org/licenses/LICENSE-2.0
  -
  - Unless required by applicable law or agreed to in writing, software
  - distributed under the License is distributed on an "AS IS" BASIS,
  - WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
  - See the License for the specific language governing permissions and
  - limitations under the License.
  -->

<template>
  <div>
    <sba-wave />
    <section>
      <sba-sticky-subnav>
        <div class="container mx-auto flex justify-between">
          <div class="flex">
            <ApplicationStats />
            <sba-confirm-button
              class="mr-1"
              :title="$t('applications.actions.refresh_applications')"
              @click="refreshApplications"
            >
              <font-awesome-icon :icon="'rotate-left'" />
            </sba-confirm-button>
            <template v-if="groupNames.length > 1">
              <sba-button-group class="mr-1">
                <sba-button
                  :title="
                    $t('applications.actions.switch_to_grouping_by_application')
                  "
                  :disabled="isGroupingFunctionActive('application')"
                  @click="() => setGroupingFunction('application')"
                >
                  <font-awesome-icon icon="list" />
                </sba-button>
                <sba-button
                  :title="
                    $t('applications.actions.switch_to_grouping_by_group')
                  "
                  :disabled="isGroupingFunctionActive('group')"
                  @click="() => setGroupingFunction('group')"
                >
                  <font-awesome-icon icon="expand" />
                </sba-button>
              </sba-button-group>
            </template>
            <ApplicationNotificationCenter
              v-if="hasNotificationFiltersSupport"
              :notification-filters="notificationFilters"
              @filter-remove="removeFilter"
            />
          </div>
          <sba-input
            v-model="routerState.q"
            :placeholder="t('term.filter')"
            name="filter"
            type="search"
          >
            <template #prepend>
              <font-awesome-icon icon="filter" />
            </template>
          </sba-input>
        </div>
      </sba-sticky-subnav>

      <div class="container mx-auto py-6">
        <sba-alert
          v-if="error"
          :error="error"
          :title="t('applications.server_connection_failed')"
          class-names="mb-6"
          severity="WARN"
        />
        <sba-panel v-if="!applicationsInitialized">
          <p
            class="is-muted is-loading"
            v-text="t('applications.loading_applications')"
          />
        </sba-panel>

        <ApplicationStatusHero v-if="applicationsInitialized" />

        <template v-if="applicationsInitialized">
          <sba-panel
            v-if="hasActiveFilter && grouped.length === 0"
            class="text-center"
          >
            {{ t('filter.no_results') }}
          </sba-panel>

          <template v-else>
            <sba-panel
              v-for="group in grouped"
              :id="group.name"
              :key="group.name"
              v-on-clickaway="(event: Event) => deselect(event, group.name)"
              :seamless="true"
              class="application-group"
              :aria-expanded="isExpanded(group.name)"
              @title-click="
                () => {
                  select(group.name);
                  toggleGroup(group.name);
                }
              "
            >
              <template #title>
                <div
                  class="items-center inline-flex flex-row min-w-116 cursor-pointer"
                >
                  <font-awesome-icon
                    icon="chevron-right"
                    class="mr-2 transition-transform"
                    :class="{
                      'rotate-90': isExpanded(group.name),
                    }"
                  />
                  <sba-status-badge
                    v-if="isGroupedByApplication"
                    class="mr-2"
                    :status="group.application?.status"
                  />

                  <span v-text="t(group.name)" />
                  <span
                    class="ml-2 text-sm text-gray-500 self-end"
                    v-text="
                      t('term.instances_tc', {
                        count: group.instances?.length ?? 0,
                      })
                    "
                  />
                </div>

                <span
                  class="hidden lg:inline ml-4"
                  v-text="group.buildVersion"
                />
              </template>

              <template v-if="isGroupedByApplication" #actions>
                <ApplicationListItemAction
                  :has-notification-filters-support="
                    hasNotificationFiltersSupport
                  "
                  :item="group.application"
                  @filter-settings="openNotificationFilterSettings"
                />
              </template>

              <template v-if="isExpanded(group.name)" #default>
                <InstancesList :instances="group.instances">
                  <template #actions="{ instance }">
                    <div class="inline-flex">
                      <sba-button
                        :as="RouterLink"
                        :to="{
                          name: 'instances/details',
                          params: { instanceId: instance.id },
                        }"
                        size="2xs"
                        class="self-center mr-1 whitespace-nowrap"
                        v-text="t('instances.open_details')"
                      />

                      <ApplicationListItemAction
                        :has-notification-filters-support="
                          hasNotificationFiltersSupport
                        "
                        :item="instance"
                        class="md:hidden"
                        size="xs"
                        @filter-settings="openNotificationFilterSettings"
                      />
                    </div>
                  </template>
                </InstancesList>
              </template>
            </sba-panel>
          </template>

          <!--
            @click.stop keeps clicks inside the popover from reaching the
            click-away handlers of the groups, which would close it and
            deselect the application.
          -->
          <Popover
            ref="notificationFilterPopover"
            class="shadow-xl!"
            @click.stop
          >
            <NotificationFilterSettings
              v-if="showNotificationFilterSettingsObject"
              :notification-filters="notificationFilters"
              :object="showNotificationFilterSettingsObject"
              @filter-add="addFilter"
              @filter-remove="removeFilter"
            />
          </Popover>
        </template>
      </div>
    </section>
  </div>
</template>

<script lang="ts" setup>
import { FontAwesomeIcon } from '@fortawesome/vue-fontawesome';
import { useNotificationCenter } from '@stekoe/vue-toast-notificationcenter';
import { groupBy, sortBy, transform } from 'lodash-es';
import { Popover } from 'primevue';
import { computed, nextTick, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink, useRoute, useRouter } from 'vue-router';

import SbaButton from '@/components/sba-button.vue';
import SbaConfirmButton from '@/components/sba-confirm-button.vue';
import SbaStickySubnav from '@/components/sba-sticky-subnav.vue';
import SbaWave from '@/components/sba-wave.vue';

import { useApplicationStore } from '@/composables/useApplicationStore';
import Application from '@/services/application';
import Instance from '@/services/instance';
import NotificationFilter from '@/services/notification-filter';
import { anyValueMatches } from '@/utils/collections';
import { Subject, concatMap, mergeWith, timer } from '@/utils/rxjs';
import { sanitizeHtml } from '@/utils/sanitizeHtml';
import { useRouterState } from '@/utils/useRouterState';
import { useSubscription } from '@/utils/useSubscription';
import ApplicationListItemAction from '@/views/applications/ApplicationListItemAction.vue';
import ApplicationNotificationCenter from '@/views/applications/ApplicationNotificationCenter.vue';
import ApplicationStats from '@/views/applications/ApplicationStats.vue';
import ApplicationStatusHero from '@/views/applications/ApplicationStatusHero.vue';
import InstancesList from '@/views/applications/InstancesList.vue';
import NotificationFilterSettings from '@/views/applications/NotificationFilterSettings.vue';

const props = defineProps({
  error: {
    type: Error,
    default: null,
  },
  selected: {
    type: String,
    default: null,
  },
});

const instanceMatchesFilter = (term: string, instance: Instance) => {
  const predicate = (value: string | number) =>
    String(value).toLowerCase().includes(term);

  return (
    anyValueMatches(instance.registration, predicate) ||
    anyValueMatches(instance.buildVersion, predicate) ||
    anyValueMatches(instance.id, predicate) ||
    anyValueMatches(instance.tags, predicate)
  );
};

type NotificationFilterSettingsObject = { id: string; name: string };

type InstancesListType = {
  name: string;
  instances: Instance[];
  application?: Application;
  buildVersion?: string;
};

const groupingFunctions = {
  application: (instance: Instance) => instance.registration.name,
  group: (instance: Instance) =>
    instance.registration.metadata?.['group'] ?? 'term.no_group',
};

const { t } = useI18n();
const router = useRouter();
const route = useRoute();
const { applications, applicationsInitialized, applicationStore } =
  useApplicationStore();
const notificationCenter = useNotificationCenter({});
const expandedGroups = ref([props.selected]);
const groupingFunction = ref(groupingFunctions.application);

const routerState = useRouterState({
  q: '',
});
const hasActiveFilter = computed(() => {
  return routerState.q?.length > 0;
});
const notificationFilterSubject = new Subject();
const hasNotificationFiltersSupport = NotificationFilter.isSupported();
const notificationFilters = ref([]);

useSubscription(
  timer(0, 60000)
    .pipe(
      mergeWith(notificationFilterSubject),
      concatMap(fetchNotificationFilters),
    )
    .subscribe({
      next: (data) => {
        notificationFilters.value = data;
      },
      error: (error) => {
        console.warn('Fetching notification filters failed with error:', error);
        notificationCenter.error(
          t('applications.fetching_notification_filters_failed'),
        );
      },
    }),
);

async function fetchNotificationFilters() {
  if (hasNotificationFiltersSupport) {
    const response = await NotificationFilter.getFilters();
    return response.data;
  }
  return [];
}

const groupNames = computed(() => {
  return [
    ...new Set(
      applications.value
        .flatMap((application: Application) => application.instances)
        .map(
          (instance: Instance) =>
            instance.registration.metadata?.['group'] ?? 'Ungrouped',
        ),
    ),
  ];
});

const grouped = computed(() => {
  const instances = applications.value.flatMap((app) => app.instances);
  const query = routerState.q?.toLowerCase();
  const matches = query
    ? instances.filter((instance) => instanceMatchesFilter(query, instance))
    : instances;
  const grouped = groupBy<Instance>(matches, groupingFunction.value);

  const list = transform<Instance[], InstancesListType[]>(
    grouped,
    (result, instances, name) => {
      const sorted = sortBy(instances, [
        (instance) => instance.registration.name,
      ]);
      const application = applicationStore.findApplicationByInstanceId(
        sorted[0].id,
      );
      result.push({
        name,
        instances: sorted,
        application,
        buildVersion: getBuildVersion(application, sorted),
      });
    },
    [],
  );

  return sortBy(list, [(item) => item.application?.status]);
});

const refreshApplications = async () => {
  try {
    await Application.refreshApplications();
    notificationCenter.success(t('applications.refreshed'));
  } catch (error) {
    console.error(error);
  }
};

function getBuildVersion(
  application: Application | undefined,
  instances: Instance[],
) {
  if (
    isGroupedByApplication.value &&
    application?.buildVersion &&
    application.instances.length === instances.length
  ) {
    return application.buildVersion;
  }

  const version = instances[0].buildVersion;
  return instances.every((instance) => instance.buildVersion === version)
    ? version
    : undefined;
}

const isGroupedByApplication = computed(() => {
  return groupingFunction.value === groupingFunctions.application;
});

if (props.selected) {
  scrollIntoView(props.selected);
}

async function scrollIntoView(id) {
  if (id) {
    await nextTick();
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({
        behavior: 'smooth',
        block: 'end',
        inline: 'nearest',
      });
    }
  }
}

const showNotificationFilterSettingsObject = ref(
  null as unknown as NotificationFilterSettingsObject,
);
const notificationFilterPopover = ref<InstanceType<typeof Popover>>();
const setGroupingFunction = (key: keyof typeof groupingFunctions) => {
  groupingFunction.value = groupingFunctions[key];
  expandedGroups.value = [];
};

const isGroupingFunctionActive = (key: keyof typeof groupingFunctions) => {
  return groupingFunction.value === groupingFunctions[key];
};

function isExpanded(name: string) {
  return expandedGroups.value.includes(name);
}

function toggleGroup(name: string) {
  if (expandedGroups.value.includes(name)) {
    expandedGroups.value = expandedGroups.value.filter((n) => n !== name);
  } else {
    expandedGroups.value = [...expandedGroups.value, name];
  }
}

function select(name: string) {
  router.push({
    name: 'applications',
    params: { selected: name },
    query: { ...route.query },
  });
}

function deselect(event: Event, expectedSelected: string) {
  if (event && event.target instanceof HTMLAnchorElement) {
    return;
  }
  closeNotificationFilterSettings();
  if (!expectedSelected || props.selected === expectedSelected) {
    router.push({ name: 'applications' });
  }
}

async function addFilter({ object, ttl }) {
  try {
    const response = await NotificationFilter.addFilter(object, ttl);
    let notificationFilter = response.data;
    notificationFilterSubject.next(notificationFilter);
    notificationCenter.success(
      sanitizeHtml(
        `${t('applications.notifications_suppressed_for', {
          name:
            notificationFilter.applicationName || notificationFilter.instanceId,
        })} <strong>${notificationFilter.expiry.fromNow(true)}</strong>.`,
      ),
    );
  } catch (error) {
    console.warn('Adding notification filter failed:', error);
  } finally {
    closeNotificationFilterSettings();
  }
}

async function removeFilter(activeFilter) {
  try {
    await activeFilter.delete();
    notificationFilterSubject.next(activeFilter.id);
    notificationCenter.success(t('applications.notification_filter.removed'));
  } catch (error) {
    console.warn('Deleting notification filter failed:', error);
  } finally {
    closeNotificationFilterSettings();
  }
}

function closeNotificationFilterSettings() {
  notificationFilterPopover.value?.hide();
}

async function openNotificationFilterSettings(
  obj: NotificationFilterSettingsObject,
  event: Event,
) {
  // currentTarget is only set while the event is dispatched, so read it
  // before awaiting anything.
  const target = event.currentTarget as HTMLElement;

  // Popover only aligns itself when it is shown, so close it first in case
  // it is open at another bell (a no-op if it is closed).
  closeNotificationFilterSettings();
  await nextTick();

  showNotificationFilterSettingsObject.value = obj;
  notificationFilterPopover.value?.show(event, target);
}
</script>

<script lang="ts">
import { defineComponent } from 'vue';
import { directive as onClickaway } from 'vue3-click-away';

import handle from '@/views/applications/handle.vue';

export default defineComponent({
  directives: { onClickaway },
  install({ viewRegistry }) {
    viewRegistry.addView({
      path: '/applications/:selected?',
      props: true,
      name: 'applications',
      handle,
      order: 0,
      component: this,
    });
    viewRegistry.addRedirect('/', 'applications');
  },
});
</script>
