import { DependencyTreeData } from '@/views/instances/sbomdependencytrees/dependencyTree';

export type SbomDependency = {
  ref: string;
  dependsOn?: string[];
};

// remove the path before the first forward slash and remove any query parameters after the first question mark from a ref.
// The remaining label is percent-decoded (e.g. %40 -> @), unless it is not valid percent-encoding.
export const normalizeNodeName = (name: string): string => {
  const label = name.replace(/^[^\/]*\//, '').replace(/\?.*$/, '');
  try {
    return decodeURIComponent(label);
  } catch {
    return label;
  }
};

type SbomComponent = {
  'bom-ref'?: string;
  group?: string;
  name?: string;
  purl?: string;
  version?: string;
  components?: SbomComponent[];
};

function componentLabels(components: SbomComponent[]) {
  const labels = new Map<string, string>();
  const visit = (component: SbomComponent) => {
    const ref = component['bom-ref'];
    if (ref && component.purl) {
      labels.set(ref, normalizeNodeName(component.purl));
    } else if (ref && !ref.startsWith('pkg:') && component.name) {
      const name = [component.group, component.name].filter(Boolean).join('/');
      labels.set(
        ref,
        component.version ? `${name}@${component.version}` : name,
      );
    }
    component.components?.forEach(visit);
  };
  components.forEach(visit);
  return labels;
}

function expandDependency(
  ref: string,
  dependenciesByRef: Map<string, SbomDependency>,
  ancestors: Set<string>,
  labels: Map<string, string>,
): DependencyTreeData {
  const name = labels.get(ref) ?? normalizeNodeName(ref);
  if (ancestors.has(ref)) return { name, cycle: true };

  // Only ancestors on this path form a cycle; shared dependencies in other
  // branches must still be expanded. Keep full references for identity.
  const path = new Set(ancestors).add(ref);
  const dependsOn = dependenciesByRef.get(ref)?.dependsOn ?? [];
  return {
    name,
    children: dependsOn.length
      ? dependsOn.map((child) =>
          expandDependency(child, dependenciesByRef, path, labels),
        )
      : undefined,
  };
}

export const retrieveChildren = (
  dependsOn: string[],
  sbomDependencies: SbomDependency[],
  ancestors: Set<string> = new Set(),
  labels = new Map<string, string>(),
): DependencyTreeData[] | undefined => {
  if (!dependsOn.length) return undefined;

  const dependenciesByRef = new Map(
    sbomDependencies.map((dependency) => [dependency.ref, dependency]),
  );
  return dependsOn.map((item) =>
    expandDependency(item, dependenciesByRef, ancestors, labels),
  );
};

export const normalizeData = (
  sbomDependencies: SbomDependency[],
  rootRef: string | undefined,
  components: SbomComponent[] = [],
): DependencyTreeData | null => {
  if (!rootRef) return null;

  const root = sbomDependencies.find((node) => node.ref === rootRef);
  if (!root) return null;

  const labels = componentLabels(components);
  return {
    name: labels.get(root.ref) ?? normalizeNodeName(root.ref),
    children: retrieveChildren(
      root.dependsOn ?? [],
      sbomDependencies,
      new Set([root.ref]),
      labels,
    ),
  };
};

export const filterTree = (
  treeData: DependencyTreeData | null,
  filter: string,
): DependencyTreeData | null => {
  if (!treeData) return null;

  if (!filter || filter.trim() === '') {
    return treeData;
  }

  const filterLowerCase = filter.trim().toLowerCase();
  const matchesCurrentNode = treeData.name
    .toLowerCase()
    .includes(filterLowerCase);

  const filteredChildren = treeData.children
    ?.map((child) => filterTree(child, filter))
    .filter((child) => child !== null) as DependencyTreeData[];

  if (matchesCurrentNode || (filteredChildren && filteredChildren.length > 0)) {
    return {
      ...treeData,
      children: filteredChildren,
    };
  }

  return null;
};
