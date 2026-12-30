import assert from 'node:assert/strict';
import { type TestContext, describe, it } from 'node:test';
import type { AppNotification, DevaimEvents, NumberedChange, Project, TrackedBranch } from '#shared/contract';
import { createClosedConversations, createTestCollection, createTestSettings } from '#test-support/fakes.ts';
import { generateWorkChange } from '#test-support/generators/conversation.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { waitUntil } from '#test-support/wait-until.ts';
import { createConversationListener } from './tell-conversations.ts';

const FRAME_MS = 16;
const IDLE = { kind: 'idle', lastTurn: null };

describe('createConversationListener', () => {
  it('sends the changes of a conversation together, once for each frame, and those of another project apart', (context) => {
    const { listener, project, sent, wait } = setUp(context);

    listener.onChange(project.id, buildChange(1));
    listener.onChange('another-project', buildChange(2));
    listener.onChange(project.id, buildChange(3));
    const sentAtOnce = [...sent];
    wait(FRAME_MS);
    listener.onChange(project.id, buildChange(4));
    wait(FRAME_MS);

    const listGroups = (projectId: string) =>
      sent.flatMap(([, event]) => {
        const group = event as DevaimEvents['conversationChanged'];
        return group.projectId === projectId ? [group.changes.map(({ changeNumber }) => changeNumber)] : [];
      });
    assert.deepEqual(
      { sentAtOnce, one: listGroups(project.id), other: listGroups('another-project') },
      { sentAtOnce: [], one: [[1, 3], [4]], other: [[2]] },
    );
  });

  it('sends the last changes of a conversation before it tells that it closed', (context) => {
    const { listener, project, sent, wait } = setUp(context);
    listener.onChange(project.id, buildChange(1));

    listener.onEnd(project.id);
    wait(FRAME_MS);

    assert.deepEqual(sent, [
      ['conversationChanged', { projectId: project.id, changes: [buildChange(1)] }],
      ['conversationEnded', { projectId: project.id }],
      ['projectActivityChanged', { projectId: project.id, activity: IDLE }],
    ]);
  });

  it('tells what the agent does, and notifies the user of a turn that ended', (context) => {
    const { listener, project, sent, notifications } = setUp(context);

    listener.onActivityChange(project.id);
    listener.onTurnEnd(project.id, { endedAt: '2026-12-27T10:00:00.000Z', outcome: 'succeeded' }, '');

    const titles = notifications.fetchAll().map(({ title }) => title.key);
    assert.deepEqual(
      { first: sent[0], titles },
      {
        first: ['projectActivityChanged', { projectId: project.id, activity: IDLE }],
        titles: ['notifications.agentDone.title'],
      },
    );
  });

  it('tracks the branch of the folder that the agent moved to', async (context) => {
    const { listener, project, projects } = setUp(context);

    listener.onMove(project.id, '/worktrees/second');
    const readBranches = (): TrackedBranch[] => projects.fetch(project.id).branches ?? [];
    await waitUntil('devaim tracks the branch', () => readBranches().length > 0);

    const [active] = readBranches().filter(({ isAgentActive }) => isAgentActive);
    assert.deepEqual(
      { branch: active?.branch, worktreePath: active?.worktreePath },
      { branch: 'main-second', worktreePath: '/worktrees/second' },
    );
  });
});

function buildChange(changeNumber: number): NumberedChange {
  return { changeNumber, change: generateWorkChange(changeNumber % 2 === 1) };
}

function setUp(context: TestContext) {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const directory = createTemporaryDirectory();
  const projects = createTestCollection<Project>(directory, 'project');
  const project = generateProject();
  projects.insert(project);
  const notifications = createTestCollection<AppNotification>(directory, 'notification');
  const sent: [string, unknown][] = [];
  const listener = createConversationListener({
    settings: createTestSettings(directory),
    projects,
    notifications,
    desktopNotifier: { isWindowFocused: () => false, show: () => {} },
    terminals: { listRunning: () => [] },
    devaimFiles: { read: () => null },
    openConversations: createClosedConversations(),
    worktrees: { inspectWorktree: async () => ({ branch: 'main-second', repoPath: directory }) },
    notify: (event: string, payload: unknown) => void sent.push([event, payload]),
  } as unknown as Parameters<typeof createConversationListener>[0]);
  return { listener, project, projects, notifications, sent, wait: (delayMs: number) => context.mock.timers.tick(delayMs) };
}
