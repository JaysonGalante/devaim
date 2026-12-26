import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { type ReviewActivity, isReviewWorking } from '#shared/review-activity.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { REVIEW_ACTIVITY_VARIABLE } from '../../domain/reviews.ts';
import plugin from './review-activity-plugin.ts';

type Plugin = typeof plugin;

interface OpencodeEvent {
  type: string;
  data: Record<string, unknown>;
}

const buildEvent = (end: string, sessionID: string): OpencodeEvent => ({ type: `session.execution.${end}`, data: { sessionID } });
const [REVIEW_STARTS, REVIEW_SUCCEEDS] = [buildEvent('started', 'ses_review'), buildEvent('succeeded', 'ses_review')];
const [SUB_AGENT_STARTS, SUB_AGENT_SUCCEEDS] = [buildEvent('started', 'ses_sub'), buildEvent('succeeded', 'ses_sub')];

describe('the plugin that tells whether a review works', () => {
  it('has the id that OpenCode loads it by', () => {
    assert.equal(plugin.id, 'devaim.review-activity');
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
      const file = writeActivityFile({ isWorking: true });

      await runPlugin(plugin, file, events);

      assert.equal(isReviewWorking(fs.readFileSync(file, 'utf8')), isWorking);
    },
  );

  it('follows the sessions that work already in the folder that OpenCode loads later', async () => {
    const file = writeActivityFile({ isWorking: true });
    const [first, second] = [await loadCopy(1), await loadCopy(2)];
    await runPlugin(first, file, [REVIEW_STARTS, SUB_AGENT_STARTS]);

    await runPlugin(second, file, [REVIEW_SUCCEEDS]);
    const whileSubAgentWorks = isReviewWorking(fs.readFileSync(file, 'utf8'));
    await runPlugin(second, file, [SUB_AGENT_SUCCEEDS]);

    assert.deepEqual([whileSubAgentWorks, isReviewWorking(fs.readFileSync(file, 'utf8'))], [true, false]);
  });

  it('owns its file as soon as OpenCode loads it, before the review can run another OpenCode', async () => {
    const file = writeActivityFile({ isWorking: true });

    await runPlugin(plugin, file, []);

    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { isWorking: true, owner: process.pid });
  });

  it('leaves the file to the review when the review runs another OpenCode in its shell', async () => {
    const activity = { isWorking: true, owner: process.ppid };
    const file = writeActivityFile(activity);

    await runPlugin(plugin, file, [REVIEW_STARTS, REVIEW_SUCCEEDS]);

    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), activity);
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

function writeActivityFile(activity: ReviewActivity): string {
  const file = path.join(createTemporaryDirectory(), 'fresh-review.activity.json');
  fs.writeFileSync(file, JSON.stringify(activity));
  return file;
}

// OpenCode loads a copy of the module for each folder that it opens.
async function loadCopy(copy: number): Promise<Plugin> {
  return ((await import(new URL(`./review-activity-plugin.ts?copy=${copy}`, import.meta.url).href)) as { default: Plugin }).default;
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
  if (file !== undefined) process.env[REVIEW_ACTIVITY_VARIABLE] = file;
  const cleanUp = copy.setup({ event: { subscribe } } as unknown as Parameters<Plugin['setup']>[0]);
  delete process.env[REVIEW_ACTIVITY_VARIABLE];
  if (subscriptions > 0) await allRead.promise;
  cleanUp();
  return subscriptions;
}
