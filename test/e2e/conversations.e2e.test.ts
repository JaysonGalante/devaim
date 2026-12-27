import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import type { Conversation, DevaimApi, DevaimEvents, NumberedChange, OpenedConversation, ProjectActivity } from '#shared/contract';
import { applyConversationChange } from '#shared/conversation-changes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';
import { isProcessAlive } from './support/process-tree.ts';
import { listProcessIdsWorkingIn } from './support/run-processes.ts';
import { waitUntil } from './support/wait-until.ts';

// The window as the preload makes it, with the events that a test keeps.
type TestedWindow = Window & { devaim: DevaimApi; keptEvents: KeptEvents };

interface KeptEvents {
  changes: NumberedChange[];
  ended: string[];
  activities: ProjectActivity['kind'][];
}

describe('the conversation of a project', () => {
  it('goes on through the calls and the events of the window, and ends with devaim', async () => {
    const { devaim, project } = await launchWithProjects();
    const { readConversation, readEvents } = await openConversation(devaim, project.id);

    await waitUntil(async () => describeEntries(await readConversation()).length === 2 && !(await readConversation()).isWorking);
    await call(devaim, 'sendMessage', project.id, 'Ask for a permission.');
    await waitUntil(async () => (await readConversation()).requests.length === 1);
    const [request] = (await readConversation()).requests;
    await call(devaim, 'answerPermission', project.id, request?.id ?? '', { kind: 'once' });
    await waitUntil(async () => !(await readConversation()).isWorking);
    await call(devaim, 'sendMessage', project.id, 'Ask for a permission.');
    await waitUntil(async () => (await readConversation()).requests.length === 1);
    // The auto mode allows what waits.
    await call(devaim, 'updateProject', project.id, { isAutoMode: true });
    await waitUntil(async () => !(await readConversation()).isWorking);
    await call(devaim, 'sendMessage', project.id, 'Take your time.');
    await waitUntil(async () => describeEntries(await readConversation()).length === 8);
    await call(devaim, 'stopAgent', project.id);
    await waitUntil(async () => !(await readConversation()).isWorking);
    const entries = describeEntries(await readConversation());
    const { activities } = await readEvents();
    const agentProcessIds = listProcessIdsWorkingIn(project.worktreePath);

    await devaim.restart();

    assert.deepEqual(entries, [
      'Read .devaim/brief.md and follow it.',
      'agent-step',
      'Ask for a permission.',
      'agent-step',
      'Ask for a permission.',
      'agent-step',
      'Take your time.',
      'agent-step',
      'stopped-run',
    ]);
    assert.deepEqual(activities, [
      ...['working', 'idle'],
      ...['working', 'waiting-for-user', 'working', 'idle'],
      ...['working', 'waiting-for-user', 'working', 'idle'],
      ...['working', 'idle'],
    ]);
    assert.deepEqual({ count: agentProcessIds.length, left: agentProcessIds.filter(isProcessAlive) }, { count: 1, left: [] });
    const savedActivities = await call(devaim, 'fetchProjectActivities');
    const saved = savedActivities[project.id];
    assert.equal(saved?.kind === 'idle' && saved.lastTurn?.outcome, 'stopped');
  });
});

// devaim opens the first project, whose agent runs in its terminal. The conversation is the one of the other.
async function launchWithProjects() {
  const [shown, project] = [1, 2].map(() => generateProject({ worktreePath: createTemporaryDirectory(), model: null }));
  assert.ok(project);
  const devaim = await launchDevaim({ userDataFiles: { 'projects.json': [shown, project] } });
  after(() => devaim.close());
  return { devaim, project };
}

// Calls the main process as the adapters of the window do.
async function call<Method extends keyof DevaimApi>(
  { page }: DevaimSession,
  method: Method,
  ...args: DevaimApi[Method] extends (...args: infer Args) => unknown ? Args : never
): Promise<DevaimApi[Method] extends (...args: never[]) => infer Answer ? Awaited<Answer> : never> {
  return page.evaluate(
    ({ name, values }) => (window as unknown as { devaim: Record<string, (...values: unknown[]) => unknown> }).devaim[name]?.(...values),
    { name: method as string, values: args as unknown[] },
  ) as never;
}

// Follows a conversation as the window will: the one that it opens, then the changes that are not in it yet.
async function openConversation(devaim: DevaimSession, projectId: string) {
  await devaim.page.evaluate((id) => {
    const { devaim: api } = window as unknown as TestedWindow;
    const kept: KeptEvents = { changes: [], ended: [], activities: [] };
    (window as unknown as TestedWindow).keptEvents = kept;
    api.onConversationChanged((event: DevaimEvents['conversationChanged']) => {
      if (event.projectId === id) kept.changes.push(...event.changes);
    });
    api.onConversationEnded((event) => kept.ended.push(event.projectId));
    api.onProjectActivityChanged((event) => {
      if (event.projectId === id) kept.activities.push(event.activity.kind);
    });
  }, projectId);
  const opened: OpenedConversation = await call(devaim, 'openConversation', projectId);
  const readEvents = () => devaim.page.evaluate(() => (window as unknown as TestedWindow).keptEvents);
  const readConversation = async (): Promise<Conversation> => {
    const { changes } = await readEvents();
    return changes
      .filter(({ changeNumber }) => changeNumber > opened.changeNumber)
      .reduce((conversation, { change }) => applyConversationChange(conversation, change), opened.conversation);
  };
  return { readConversation, readEvents };
}

function describeEntries({ entries }: Conversation): string[] {
  return entries.map((entry) => (entry.kind === 'user-message' ? entry.text : entry.kind));
}
