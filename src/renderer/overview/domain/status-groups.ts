import type { Project } from '#shared/contract';
import { type LiveStatus, type StatusGroup, findGroup } from './live-status.ts';

export type TypeFilter = Project['type'] | 'all';

const GROUPS: readonly StatusGroup[] = ['attention', 'working', 'ready'];

// The projects of a type, or all of them, in their groups. A group without a project does not show.
export function listGroups<Item extends { readonly project: Pick<Project, 'type'>; readonly status: LiveStatus }>(
  items: readonly Item[],
  filter: TypeFilter,
): Array<{ id: StatusGroup; items: Item[] }> {
  const shown = items.filter(({ project }) => filter === 'all' || project.type === filter);
  return GROUPS.map((id) => ({ id, items: shown.filter(({ status }) => findGroup(status) === id) })).filter(
    (group) => group.items.length > 0,
  );
}
