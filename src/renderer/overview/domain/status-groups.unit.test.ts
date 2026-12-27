import { describe, expect, it } from 'vitest';
import type { Project } from '#shared/contract';
import type { LiveStatus } from './live-status.ts';
import { type TypeFilter, listGroups } from './status-groups.ts';

const item = (id: string, type: Project['type'], status: LiveStatus) => ({ id, project: { type }, status });
const ITEMS = [
  item('idle', 'feature', { kind: 'idle', idleSince: null }),
  item('failed', 'bug', { kind: 'setup-failed' }),
  item('works', 'bug', { kind: 'working', since: null, task: null }),
  item('asks', 'dri', { kind: 'open-questions', count: 1 }),
  item('pages', 'dri', { kind: 'pages-copied', haveLocalChanges: false, idleSince: null }),
];

describe('listGroups', () => {
  it.each<{ filter: TypeFilter; groups: Record<string, string[]> }>([
    { filter: 'all', groups: { attention: ['failed', 'asks'], working: ['works'], ready: ['idle', 'pages'] } },
    { filter: 'dri', groups: { attention: ['asks'], ready: ['pages'] } },
    { filter: 'feature', groups: { ready: ['idle'] } },
    { filter: 'free', groups: {} },
  ])('gives the projects of $filter in their groups, in the order given, without an empty one', ({ filter, groups }) => {
    const listed = listGroups(ITEMS, filter).map((group) => [group.id, group.items.map(({ id }) => id)]);

    expect(listed).toEqual(Object.entries(groups));
  });
});
