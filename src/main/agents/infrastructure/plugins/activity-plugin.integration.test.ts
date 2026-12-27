import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, mock } from 'node:test';
import { type AgentActivity, isAgentWorking } from '#shared/agent-activity.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { ACTIVITY_FILE_VARIABLE } from '../../domain/agent-event.ts';
import plugin from './activity-plugin.ts';

type Plugin = typeof plugin;

interface OpencodeEvent {
  type: string;
  data: Record<string, unknown>;
}

const buildEvent = (end: string, sessionID: string): OpencodeEvent => ({ type: `session.execution.${end}`, data: { sessionID } });
const [REVIEW_STARTS, REVIEW_SUCCEEDS] = [buildEvent('started', 'ses_review'), buildEvent('succeeded', 'ses_review')];
const [SUB_AGENT_STARTS, SUB_AGENT_SUCCEEDS] = [buildEvent('started', 'ses_sub'), buildEvent('succeeded', 'ses_sub')];
const askPermission = (id: string, sessionID = 'ses_review'): OpencodeEvent => ({ type: 'permission.asked', data: { id, sessionID } });
const askQuestion = (id: string): OpencodeEvent => ({ type: 'form.created', data: { form: { id, sessionID: 'ses_review' } } });
const ANSWERED = { id: 'question', sessionID: 'ses_review' };
const ALLOWED: OpencodeEvent = { type: 'permission.replied', data: { requestID: 'command', sessionID: 'ses_review' } };
const START = { isWorking: true, isWaitingForUser: false, since: '2026-01-05T10:00:00.000Z' };

describe('the plugin that tells whether an agent works', () => {
  it('has the id that OpenCode loads it by', () => {
    assert.equal(plugin.id, 'devaim.activity');
  });

  itParam(
    'gives isWorking: ${value.isWorking} after ${value.label}',
    [
      { label: 'its start', events: [REVIEW_STARTS], isWorking: true },
      { label: 'the end of its turn', events: [REVIEW_STARTS, REVIEW_SUCCEEDS], isWorking: false },
      { label: 'a turn that failed', events: [REVIEW_STARTS, buildEvent('failed', 'ses_review')], isWorking: false },
      { label: 'a turn that the user stopped', events: [REVIEW_STARTS, buildEvent('interrupted', 'ses_review')], isWorking: false },
      { label: 'another message', events: [REVIEW_STARTS, REVIEW_SUCCEEDS, REVIEW_STARTS], isWorking: true },
      {
        label: 'the end of its turn, while a sub-agent works',
        events: [REVIEW_STARTS, SUB_AGENT_STARTS, REVIEW_SUCCEEDS],
        isWorking: true,
      },
      {
        label: 'the end of its sub-agent',
        events: [REVIEW_STARTS, SUB_AGENT_STARTS, REVIEW_SUCCEEDS, SUB_AGENT_SUCCEEDS],
        isWorking: false,
      },
      { label: 'the end of a turn whose start OpenCode sent before it loaded the plugin', events: [REVIEW_SUCCEEDS], isWorking: false },
      {
        label: 'the end of its turn, after an event that it cannot read',
        events: [REVIEW_STARTS, { type: 'session.execution.failed' } as OpencodeEvent, REVIEW_SUCCEEDS],
        isWorking: false,
      },
      { label: 'an event of another kind', events: [REVIEW_STARTS, { ...REVIEW_SUCCEEDS, type: 'session.idle' }], isWorking: true },
    ],
    async ({ events, isWorking }) => {
      const file = writeActivityFile(START);

      await runPlugin(plugin, file, events);

      assert.equal(isAgentWorking(fs.readFileSync(file, 'utf8')), isWorking);
    },
  );

  itParam(
    'gives isWaitingForUser: ${value.isWaitingForUser} after ${value.label}',
    [
      { label: 'a permission that it asks for', events: [askPermission('command')], isWaitingForUser: true },
      { label: 'the answer to it', events: [askPermission('command'), ALLOWED], isWaitingForUser: false },
      {
        label: 'the answer to one of two permissions',
        events: [askPermission('command'), askPermission('edit'), ALLOWED],
        isWaitingForUser: true,
      },
      { label: 'a question', events: [askQuestion('question')], isWaitingForUser: true },
      {
        label: 'the answer to the question',
        events: [askQuestion('question'), { type: 'form.replied', data: ANSWERED }],
        isWaitingForUser: false,
      },
      {
        label: 'a question that the user dismissed',
        events: [askQuestion('question'), { type: 'form.cancelled', data: ANSWERED }],
        isWaitingForUser: false,
      },
      {
        label: 'a permission of its sub-agent, once it ended its own turn',
        events: [SUB_AGENT_STARTS, askPermission('command', 'ses_sub'), REVIEW_SUCCEEDS],
        isWaitingForUser: true,
      },
      {
        label: 'the end of the session that asked, without an answer',
        events: [askPermission('command'), askQuestion('question'), buildEvent('interrupted', 'ses_review')],
        isWaitingForUser: false,
      },
    ],
    async ({ events, isWaitingForUser }) => {
      const file = writeActivityFile(START);

      await runPlugin(plugin, file, [REVIEW_STARTS, ...events]);

      assert.equal(readActivity(file).isWaitingForUser, isWaitingForUser);
    },
  );

  it('still works while it waits for the user', async () => {
    const file = writeActivityFile(START);

    await runPlugin(plugin, file, [REVIEW_STARTS, askPermission('command')]);

    assert.equal(readActivity(file).isWorking, true);
  });

  it('waits but no longer works, once its turn ended with a question of an MCP server still open', async () => {
    const file = writeActivityFile(START);
    // OpenCode gives such a question no session of the agent.
    const ofMcpServer: OpencodeEvent = { type: 'form.created', data: { form: { id: 'question', sessionID: 'global' } } };

    await runPlugin(plugin, file, [REVIEW_STARTS, ofMcpServer, REVIEW_SUCCEEDS]);

    const { isWorking, isWaitingForUser } = readActivity(file);
    assert.deepEqual({ isWorking, isWaitingForUser }, { isWorking: false, isWaitingForUser: true });
  });

  itParam(
    'gives the start of ${value.label} when it works again ${value.after} ms after its last sub-agent ended',
    [
      { label: 'the same work', after: 8, since: '2026-01-05T10:05:00.000Z' },
      { label: 'another work', after: 2000, since: '2026-01-05T10:09:02.000Z' },
    ],
    async ({ after: afterMs, since }) => {
      mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-01-05T10:05:00.000Z') });
      const file = writeActivityFile({ ...START, isWorking: false });
      await runPlugin(plugin, file, [SUB_AGENT_STARTS]);
      mock.timers.setTime(Date.parse('2026-01-05T10:09:00.000Z'));
      await runPlugin(plugin, file, [SUB_AGENT_SUCCEEDS]);
      mock.timers.setTime(Date.parse('2026-01-05T10:09:00.000Z') + afterMs);

      await runPlugin(plugin, file, [REVIEW_STARTS]);

      mock.timers.reset();
      assert.equal(readActivity(file).since, since);
    },
  );

  it('gives when the agent began to work, to wait and to rest, and goes on from the start of the work after an answer', async (context) => {
    context.mock.timers.enable({ apis: ['Date'], now: Date.parse(START.since) });
    const file = writeActivityFile({ ...START, isWorking: false });
    const readSinceAt = async (time: string, events: OpencodeEvent[]) => {
      context.mock.timers.setTime(Date.parse(`2026-01-05T${time}:00.000Z`));
      await runPlugin(plugin, file, events);
      return readActivity(file).since.slice(11, 16);
    };

    const since = {
      atWork: await readSinceAt('10:05', [REVIEW_STARTS]),
      withSubAgent: await readSinceAt('10:06', [SUB_AGENT_STARTS]),
      asked: await readSinceAt('10:07', [askPermission('command')]),
      askedAgain: await readSinceAt('10:08', [askPermission('edit')]),
      answered: await readSinceAt('10:09', [ALLOWED, { ...ALLOWED, data: { requestID: 'edit' } }]),
      done: await readSinceAt('10:10', [REVIEW_SUCCEEDS, SUB_AGENT_SUCCEEDS]),
      atWorkAgain: await readSinceAt('10:11', [REVIEW_STARTS]),
    };

    assert.deepEqual(since, {
      ...{ atWork: '10:05', withSubAgent: '10:05', asked: '10:07', askedAgain: '10:07', answered: '10:05', done: '10:10' },
      atWorkAgain: '10:11',
    });
  });

  it('writes with the next event what it could not write', async () => {
    const file = writeActivityFile(START);
    const directory = path.dirname(file);
    await runPlugin(plugin, file, [REVIEW_STARTS]);
    fs.chmodSync(directory, 0o555);
    await runPlugin(plugin, file, [REVIEW_SUCCEEDS]);
    fs.chmodSync(directory, 0o755);
    const onceFailed = readActivity(file).isWorking;

    await runPlugin(plugin, file, [REVIEW_SUCCEEDS]);

    assert.deepEqual([onceFailed, readActivity(file).isWorking], [true, false]);
  });

  it('starts from what devaim wrote, such as an agent that does nothing until the user writes', async () => {
    const file = writeActivityFile({ ...START, isWorking: false });
    await runPlugin(plugin, file, []);
    const beforeMessage = readActivity(file);

    await runPlugin(plugin, file, [REVIEW_STARTS]);

    assert.deepEqual([beforeMessage, readActivity(file).isWorking], [{ ...START, isWorking: false, owner: process.pid }, true]);
  });

  it('follows the sessions that work already in the folder that OpenCode loads later', async () => {
    const file = writeActivityFile(START);
    const [first, second] = [await loadCopy(1), await loadCopy(2)];
    await runPlugin(first, file, [REVIEW_STARTS, SUB_AGENT_STARTS]);

    await runPlugin(second, file, [REVIEW_SUCCEEDS]);
    const whileSubAgentWorks = isAgentWorking(fs.readFileSync(file, 'utf8'));
    await runPlugin(second, file, [SUB_AGENT_SUCCEEDS]);

    assert.deepEqual([whileSubAgentWorks, isAgentWorking(fs.readFileSync(file, 'utf8'))], [true, false]);
  });

  it('owns its file as soon as OpenCode loads it, before the review can run another OpenCode', async () => {
    const file = writeActivityFile(START);

    await runPlugin(plugin, file, []);

    assert.deepEqual(readActivity(file), { ...START, owner: process.pid });
  });

  it('leaves the file to the review when the review runs another OpenCode in its shell', async () => {
    const activity = { ...START, owner: process.ppid };
    const file = writeActivityFile(activity);

    await runPlugin(plugin, file, [REVIEW_STARTS, REVIEW_SUCCEEDS]);

    assert.deepEqual(readActivity(file), activity);
  });

  itParam(
    'follows nothing ${value.label}',
    [
      { label: 'without a file, as in an OpenCode that devaim did not start', file: undefined },
      { label: 'when its file is gone', file: path.join(createTemporaryDirectory(), 'gone.json') },
    ],
    async ({ file }) => {
      const subscriptions = await runPlugin(plugin, file, [REVIEW_SUCCEEDS]);

      assert.deepEqual({ subscriptions, isWritten: file !== undefined && fs.existsSync(file) }, { subscriptions: 0, isWritten: false });
    },
  );
});

function writeActivityFile(activity: AgentActivity): string {
  const file = path.join(createTemporaryDirectory(), 'fresh-review.activity.json');
  fs.writeFileSync(file, JSON.stringify(activity));
  return file;
}

function readActivity(file: string): AgentActivity {
  return JSON.parse(fs.readFileSync(file, 'utf8')) as AgentActivity;
}

// OpenCode loads a copy of the module for each folder that it opens.
async function loadCopy(copy: number): Promise<Plugin> {
  return ((await import(new URL(`./activity-plugin.ts?copy=${copy}`, import.meta.url).href)) as { default: Plugin }).default;
}

// Runs the plugin on a stand-in for OpenCode until it has read the events, and gives how many times it asked for them.
async function runPlugin(copy: Plugin, file: string | undefined, events: OpencodeEvent[]): Promise<number> {
  let subscriptions = 0;
  const allRead = Promise.withResolvers<void>();
  async function* subscribe({ types }: { types: readonly string[] }) {
    subscriptions += 1;
    try {
      yield* events.filter(({ type }) => types.includes(type));
    } finally {
      allRead.resolve();
    }
  }
  if (file !== undefined) process.env[ACTIVITY_FILE_VARIABLE] = file;
  const cleanUp = copy.setup({ event: { subscribe } } as unknown as Parameters<Plugin['setup']>[0]);
  delete process.env[ACTIVITY_FILE_VARIABLE];
  if (subscriptions > 0) await allRead.promise;
  cleanUp();
  return subscriptions;
}
