import { describe, expect, it } from 'vitest';
import { effectScope, shallowRef } from 'vue';
import { generateProject } from '#test-support/generators/project.ts';
import { useAttentionCount } from './use-attention-count.ts';
import type { ProjectLiveStatus } from './use-live-statuses.ts';

const project = generateProject();
const NEEDED: ProjectLiveStatus = { project, status: { kind: 'open-questions', count: 1 } };
const FAILED: ProjectLiveStatus = { project, status: { kind: 'setup-failed' } };
const WORKING: ProjectLiveStatus = { project, status: { kind: 'working', since: null, task: null } };
const IDLE: ProjectLiveStatus = { project, status: { kind: 'idle', idleSince: null } };

function countAttention({ readAt = 0, error = null }: { readAt?: number; error?: Error | null } = {}) {
  const live = {
    statuses: shallowRef<readonly ProjectLiveStatus[] | undefined>([NEEDED, WORKING, FAILED, IDLE]),
    github: { readAt: shallowRef(readAt), error: shallowRef<unknown>(error), isReading: shallowRef(false) },
  };
  const count = effectScope().run(() => useAttentionCount(live));
  return { live, read: () => count?.value };
}

describe('useAttentionCount', () => {
  it('counts the projects that need the user, as they change', () => {
    const { live, read } = countAttention({ readAt: 1 });
    const counts = [read()];

    for (const statuses of [[NEEDED, IDLE], [IDLE], undefined]) {
      live.statuses.value = statuses;
      counts.push(read());
    }

    expect(counts).toEqual([2, 1, 0, 0]);
  });

  it.each([
    { what: 'answers', change: { readAt: 5, error: null } },
    { what: 'cannot be read', change: { readAt: 0, error: new Error('gh: not found') } },
  ])('counts nothing until GitHub $what, then goes on whatever comes next', ({ change }) => {
    const { live, read } = countAttention();
    const counts = [read()];

    live.github.readAt.value = change.readAt;
    live.github.error.value = change.error;
    counts.push(read());
    // A new repository, which GitHub has not told of yet.
    live.github.readAt.value = 0;
    live.github.error.value = null;
    counts.push(read());

    expect(counts).toEqual([0, 2, 2]);
  });
});
