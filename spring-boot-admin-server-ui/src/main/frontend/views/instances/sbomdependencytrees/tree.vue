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
  <sba-instance-section :error="error" :loading="isLoading">
    <sba-panel :title="sbomId">
      <sba-alert
        v-if="!isLoading && !error && !normalizedData"
        severity="WARN"
        :error="t('instances.dependencies.no_data_provided')"
      />
      <div ref="treeContainer" class="x-scroller"></div>
    </sba-panel>

    <div
      class="flex flex-wrap items-center justify-center gap-6 p-4 bg-white rounded-lg shadow-sm border border-gray-200 text-sm"
    >
      <div class="flex items-center gap-2">
        {{ t('instances.sbom.legend.title') }}
      </div>
      <div class="flex items-center gap-2">
        <div class="node w-3 h-3 rounded-full shadow-sm"></div>
        <span>{{ t('instances.sbom.legend.node') }}</span>
      </div>
      <div class="flex items-center gap-2">
        <div class="node-with-children w-3 h-3 rounded-full shadow-sm"></div>
        <span>{{ t('instances.sbom.legend.node_with_children') }}</span>
      </div>
      <div class="flex items-center gap-2">
        <span aria-hidden="true">↩</span>
        <span>{{ t('instances.sbom.legend.cycle') }}</span>
      </div>
    </div>
  </sba-instance-section>
</template>

<script setup lang="ts">
import * as d3 from 'd3';
import { debounce } from 'lodash-es';
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from 'vue';
import { useI18n } from 'vue-i18n';

import SbaAlert from '@/components/sba-alert.vue';
import SbaPanel from '@/components/sba-panel.vue';

import Instance from '@/services/instance';
import {
  D3DependencyTree,
  DependencyTreeData,
  createDependencyTree,
  rerenderDependencyTree,
} from '@/views/instances/sbomdependencytrees/dependencyTree';
import {
  filterTree,
  normalizeData,
} from '@/views/instances/sbomdependencytrees/sbomUtils';
import SbaInstanceSection from '@/views/instances/shell/sba-instance-section.vue';

const props = defineProps<{
  sbomId: string;
  instance: Instance;
  filter?: string;
}>();
const { t } = useI18n();

const treeContainer = ref<HTMLElement | null>(null);
const normalizedData = shallowRef<DependencyTreeData | null>(null);
const rootNode = ref<D3DependencyTree | null>(null);
const error = ref<string | null>(null);
const isLoading = ref<boolean | null>(true);

const filteredData = computed(() =>
  filterTree(normalizedData.value, props.filter || ''),
);

const fetchSbomDependencies = async (sbomId: string): Promise<void> => {
  error.value = null;
  isLoading.value = true;
  try {
    const res = await props.instance.fetchSbom(sbomId);
    const root = res.data.metadata?.component;
    normalizedData.value = normalizeData(
      res.data.dependencies ?? [],
      root?.['bom-ref'],
      [...(root ? [root] : []), ...(res.data.components ?? [])],
    );
    await renderTree();
  } catch (err) {
    console.warn('Fetching sbom failed:', err);
    error.value = err;
  } finally {
    isLoading.value = false;
  }
};

const renderTree = async (): Promise<void> => {
  rootNode.value = await createDependencyTree(
    treeContainer.value!,
    filteredData.value,
  );
};

const updateTree = async (): Promise<void> => {
  isLoading.value = true;
  await rerenderDependencyTree(rootNode.value, filteredData.value);
  isLoading.value = false;
};

const rerenderOrUpdateTree = async (
  newVal: string,
  oldVal: string,
): Promise<void> => {
  if (normalizedData.value) {
    if (!rootNode.value || !newVal.trim() || newVal === oldVal) {
      await renderTree();
    } else {
      await updateTree();
    }
  }
};

const debouncedRerenderOrUpdateTree = debounce(rerenderOrUpdateTree, 1000);

watch(
  () => props.filter,
  (newVal, oldVal) => {
    if (newVal !== oldVal && treeContainer.value !== null) {
      debouncedRerenderOrUpdateTree(newVal || '', oldVal || '');
    }
  },
  { immediate: true },
);

onMounted(() => {
  fetchSbomDependencies(props.sbomId);
});

onBeforeUnmount(() => {
  debouncedRerenderOrUpdateTree.cancel();

  // Clean up D3 elements
  if (rootNode.value && treeContainer.value) {
    d3.select(treeContainer.value).select('.sbom-tooltip').remove();
    d3.select(treeContainer.value).select('svg').selectAll('*').on('.', null);
  }
});
</script>

<style scoped>
@reference "../../../index.css";
.x-scroller {
  overflow-x: auto;
}

:deep(.node) {
  --color: #d0f7df;
  fill: var(--color);
  background-color: var(--color);
}

:deep(.node-with-children) {
  --color: #91e8e0;
  fill: var(--color);
  background-color: var(--color);
}

:deep(.edge) {
  stroke: #cccccc;
  stroke-width: 1;
}

:deep(.node-cycle) {
  stroke: currentColor;
  stroke-dasharray: 4 2;
}
</style>
