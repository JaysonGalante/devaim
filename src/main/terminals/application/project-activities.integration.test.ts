import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { type ConversationActivity, RESTING_ACTIVITY } from '#main/conversations/domain/conversation-activity.ts';
import type { EndedTurn, Project } from '#shared/contract';
import { createTestCollection } from '#test-support/fakes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { fetchProjectActivities, tellActivityOfFileChange, tellProjectActivity } from './project-activities.ts';

const SINCE = '2026-01-05T10:00:00.000Z';
const WORKING = JSON.stringify({ isWorking: true, isWaitingForUser: false, since: SINCE });
const WAITING = JSON.stringify({ isWorking: true, isWaitingForUser: true, since: SINCE });
const TURN_ENDED = JSON.stringify({ type: 'idle', at: SINCE, sessionId: 'ses_main' });
const SUB_AGENT_ENDED = JSON.stringify({ type: 'idle', at: SINCE, sessionId: 'ses_sub' });

describe('fetchProjectActivities', () => {
  it('gives what the agents of each project do, from the files of those that run', () => {
    const { dependencies } = setUpActivities([
      { id: 'agent-works', running: ['shell', 'agent'], files: { 'agent-activity.json': WORKING } },
      { id: 'review-waits', running: ['review:fresh-review'], files: { 'reviews/fresh-review.activity.json': WAITING } },
      { id: 'only-its-shell', running: ['shell', 'setup'], files: { 'agent-activity.json': WORKING } },
      { id: 'agent-quit', running: [], files: { 'agent-activity.json': WORKING, 'agent-event.json': TURN_ENDED } },
      { id: 'sub-agent-ended', running: [], files: { 'agent-event.json': SUB_AGENT_ENDED } },
      // Its id is the start of another one.
      { id: 'agent', running: [], files: {} },
    ]);

    const activities = fetchProjectActivities(dependencies);

    assert.deepEqual(activities, {
      'agent-works': { kind: 'working', since: SINCE, reviewId: null },
      'review-waits': { kind: 'waiting-for-user', since: SINCE, reviewId: 'fresh-review' },
      'only-its-shell': { kind: 'idle', lastTurn: null },
      'agent-quit': { kind: 'idle', lastTurn: { endedAt: SINCE, outcome: 'succeeded' } },
      'sub-agent-ended': { kind: 'idle', lastTurn: null },
      agent: { kind: 'idle', lastTurn: null },
    });
  });

  it('gives what the agent of a conversation does, and its last turn once it rests or is gone', () => {
    const lastTurn = { endedAt: '2026-01-05T11:00:00.000Z', outcome: 'failed' } as const;
    const { dependencies } = setUpActivities([
      { id: 'works', conversation: { ...RESTING_ACTIVITY, workingSince: SINCE } },
      { id: 'waits', conversation: { ...RESTING_ACTIVITY, workingSince: '2026-01-05T09:00:00.000Z', waitingSince: SINCE } },
      { id: 'rests', conversation: RESTING_ACTIVITY, lastTurn, files: { 'agent-event.json': TURN_ENDED } },
      {
        id: 'its-review-works',
        conversation: RESTING_ACTIVITY,
        running: ['review:fresh-review'],
        files: { 'reviews/fresh-review.activity.json': WORKING },
      },
      { id: 'closed', lastTurn, files: { 'agent-event.json': TURN_ENDED } },
    ]);

    const activities = fetchProjectActivities(dependencies);

    assert.deepEqual(activities, {
      works: { kind: 'working', since: SINCE, reviewId: null },
      waits: { kind: 'waiting-for-user', since: SINCE, reviewId: null },
      rests: { kind: 'idle', lastTurn },
      'its-review-works': { kind: 'working', since: SINCE, reviewId: 'fresh-review' },
      closed: { kind: 'idle', lastTurn },
    });
  });

  it('gives the other projects when the files of one cannot be read', (context) => {
    const warn = context.mock.method(console, 'warn', () => {});
    const { dependencies } = setUpActivities([
      { id: 'works', running: ['agent'], files: { 'agent-activity.json': WORKING } },
      { id: 'unreadable', running: ['agent'], files: {} },
    ]);
    const { read } = dependencies.devaimFiles;
    dependencies.devaimFiles.read = (project, fileName) => {
      if (project.id === 'unreadable') throw new Error('EACCES: permission denied');
      return read(project, fileName);
    };

    const activities = fetchProjectActivities(dependencies);

    assert.deepEqual(activities, {
      works: { kind: 'working', since: SINCE, reviewId: null },
      unreadable: { kind: 'working', since: null, reviewId: null },
    });
    assert.equal(warn.mock.callCount(), 2);
  });
});

describe('tellActivityOfFileChange', () => {
  itParam(
    'tells the window what the agents do once ${value} changes',
    ['agent-activity.json', 'agent-event.json', 'reviews/fresh-review.activity.json'],
    (fileName) => {
      const { dependencies, told } = setUpActivities([{ id: 'project-1', running: ['agent'], files: { 'agent-activity.json': WAITING } }]);

      tellActivityOfFileChange(dependencies, { projectId: 'project-1', fileName });

      assert.deepEqual(told, [
        ['projectActivityChanged', { projectId: 'project-1', activity: { kind: 'waiting-for-user', since: SINCE, reviewId: null } }],
      ]);
    },
  );

  itParam('tells nothing once ${value} changes', ['issue.md', 'agent-location.json', 'reviews/fresh-review.md'], (fileName) => {
    const { dependencies, told } = setUpActivities([{ id: 'project-1', running: [], files: {} }]);

    tellActivityOfFileChange(dependencies, { projectId: 'project-1', fileName });

    assert.deepEqual(told, []);
  });
});

describe('tellProjectActivity', () => {
  it('tells nothing of a deleted project, whose terminals end last', () => {
    const { dependencies, told } = setUpActivities([]);

    tellProjectActivity(dependencies, 'deleted');

    assert.deepEqual(told, []);
  });
});

interface ActivityEntry {
  id: string;
  // The kinds of its terminals that run.
  running?: string[];
  // Those of its .devaim folder.
  files?: Record<string, string>;
  // What the agent of its open conversation does.
  conversation?: ConversationActivity;
  lastTurn?: EndedTurn;
}

function setUpActivities(entries: readonly ActivityEntry[]) {
  const projects = createTestCollection<Project>(createTemporaryDirectory(), 'project');
  for (const { id, lastTurn } of entries) projects.insert(generateProject({ id, agentSessionId: 'ses_main', lastTurn }));
  const sessionIds = entries.flatMap(({ id, running = [] }) => running.map((kind) => `${id}:${kind}`));
  const told: unknown[] = [];
  const dependencies = {
    projects,
    terminals: { listRunning: (prefix: string) => sessionIds.filter((sessionId) => sessionId.startsWith(prefix)) },
    devaimFiles: { read: ({ id }: Project, fileName: string) => entries.find((entry) => entry.id === id)?.files?.[fileName] ?? null },
    openConversations: { readActivity: (projectId: string) => entries.find(({ id }) => id === projectId)?.conversation ?? null },
    notify: (event: string, payload: unknown) => void told.push([event, payload]),
  };
  return { dependencies, told };
}
