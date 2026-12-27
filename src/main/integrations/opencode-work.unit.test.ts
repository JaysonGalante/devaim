import assert from 'node:assert/strict';
import { type TestContext, describe, it } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { type WorkEvent, createWorkFollower } from './opencode-work.ts';

const STARTED = 'session.execution.started';
const SUCCEEDED = 'session.execution.succeeded';
const PAUSE_MS = 200;
const ENDS: WorkEvent['type'][] = [SUCCEEDED, 'session.execution.failed', 'session.execution.interrupted', 'session.deleted'];

describe('createWorkFollower', () => {
  for (const end of ENDS) {
    it(`tells once that the agent works, then that it stopped with ${end}`, (context) => {
      const { work, told, wait } = setUp(context);

      for (const type of [STARTED, STARTED, end, end] as const) work.follow(buildEvent(type));
      wait(PAUSE_MS);

      assert.deepEqual(told, [true, false]);
    });
  }

  it('works until the last of its sub-agents stops', (context) => {
    const { work, told, wait } = setUp(context);
    for (const sessionId of ['ses_agent', 'ses_first', 'ses_second']) work.follow(buildEvent(STARTED, sessionId));
    for (const sessionId of ['ses_agent', 'ses_second']) work.follow(buildEvent(SUCCEEDED, sessionId));
    wait(PAUSE_MS);
    const toldBefore = [...told];
    const workingBefore = work.listWorkingSessions();

    work.follow(buildEvent(SUCCEEDED, 'ses_first'));
    wait(PAUSE_MS);

    assert.deepEqual({ toldBefore, workingBefore, told }, { toldBefore: [true], workingBefore: ['ses_first'], told: [true, false] });
  });

  it('has not stopped when OpenCode starts the agent again just after the end of its sub-agent', (context) => {
    const { work, told, wait } = setUp(context);
    work.follow(buildEvent(STARTED, 'ses_child'));
    work.follow(buildEvent(SUCCEEDED, 'ses_child'));
    wait(PAUSE_MS - 1);
    const isWorkingInBetween = work.isWorking();

    work.follow(buildEvent(STARTED, 'ses_agent'));
    wait(PAUSE_MS);

    assert.deepEqual({ isWorkingInBetween, told }, { isWorkingInBetween: true, told: [true] });
  });

  it('has not stopped while devaim starts the agent again, however long it takes', async (context) => {
    const { work, told, wait } = setUp(context);
    const restarted = Promise.withResolvers<void>();
    work.follow(buildEvent(STARTED));

    const bridging = work.bridge(() => restarted.promise);
    work.follow(buildEvent(SUCCEEDED));
    wait(10 * PAUSE_MS);
    const toldMeanwhile = [...told];
    restarted.resolve();
    await bridging;
    wait(PAUSE_MS);

    assert.deepEqual({ toldMeanwhile, told }, { toldMeanwhile: [true], told: [true, false] });
  });

  it('has not stopped while OpenCode is about to start the agent, however long it takes', async (context) => {
    const { work, told, wait } = setUp(context);
    work.follow(buildEvent(STARTED, 'ses_child'));
    work.follow(buildEvent(SUCCEEDED, 'ses_child'));

    work.expectStart('ses_agent');
    wait(10 * PAUSE_MS);
    const toldMeanwhile = [...told];
    work.follow(buildEvent(STARTED, 'ses_agent'));
    await setImmediate();
    work.follow(buildEvent(SUCCEEDED, 'ses_agent'));
    wait(PAUSE_MS);

    assert.deepEqual({ toldMeanwhile, told }, { toldMeanwhile: [true], told: [true, false] });
  });

  it('expects no other start of an agent that works', (context) => {
    const { work, told, wait } = setUp(context);
    work.follow(buildEvent(STARTED));

    work.expectStart('ses_agent');
    work.follow(buildEvent(SUCCEEDED));
    wait(PAUSE_MS);

    assert.deepEqual(told, [true, false]);
  });

  it('works from the moment that devaim sends a message, before OpenCode answers or tells it', async (context) => {
    const { work, told, wait } = setUp(context);
    const sent = Promise.withResolvers<void>();

    const sending = work.start('ses_agent', () => sent.promise);
    const toldAtOnce = [...told];
    sent.resolve();
    await sending;
    wait(PAUSE_MS);
    work.follow(buildEvent(STARTED));
    await setImmediate();
    work.follow(buildEvent(SUCCEEDED));
    wait(PAUSE_MS);

    assert.deepEqual({ toldAtOnce, told }, { toldAtOnce: [true], told: [true, false] });
  });

  it('expects one start after two messages that devaim sends at once', async (context) => {
    const { work, told, wait } = setUp(context);

    await Promise.all([work.start('ses_agent', async () => {}), work.start('ses_agent', async () => {})]);
    work.follow(buildEvent(STARTED));
    await setImmediate();
    work.follow(buildEvent(SUCCEEDED));
    wait(PAUSE_MS);

    assert.deepEqual(told, [true, false]);
  });

  it('does not wait for another start when the agent works already', async (context) => {
    const { work } = setUp(context);
    work.follow(buildEvent(STARTED));
    let hasSent = false;

    await work.start('ses_agent', async () => (hasSent = true));

    assert.equal(hasSent, true);
  });

  it('rests again when the message could not be sent', async (context) => {
    const { work, told, wait } = setUp(context);

    const sending = work.start('ses_agent', () => Promise.reject(new Error('Refused.')));

    await assert.rejects(sending, { message: 'Refused.' });
    wait(PAUSE_MS);
    assert.deepEqual(told, [true, false]);
  });

  it('waits until the session itself starts', async (context) => {
    const { work } = setUp(context);
    let hasStarted = false;
    const waiting = work.waitForStart('ses_agent').then(() => (hasStarted = true));

    work.follow(buildEvent(STARTED, 'ses_other'));
    await setImmediate();
    const hasStartedWithAnother = hasStarted;
    work.follow(buildEvent(STARTED, 'ses_agent'));
    await waiting;

    assert.equal(hasStartedWithAnother, false);
  });

  it('does not wait for ever for a session that does not start', async (context) => {
    const { work, wait } = setUp(context);

    const waiting = work.waitForStart('ses_agent');
    wait(5_000);

    await assert.doesNotReject(waiting);
  });

  it('tells the stop of an agent that devaim could not start again', async (context) => {
    const { work, told, wait } = setUp(context);
    work.follow(buildEvent(STARTED));
    work.follow(buildEvent(SUCCEEDED));

    await assert.rejects(work.bridge(() => Promise.reject(new Error('Refused.'))));
    wait(PAUSE_MS);

    assert.deepEqual(told, [true, false]);
  });
});

function setUp(context: TestContext) {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const told: boolean[] = [];
  const work = createWorkFollower((isWorking) => told.push(isWorking));
  return { work, told, wait: (durationMs: number) => context.mock.timers.tick(durationMs) };
}

function buildEvent(type: WorkEvent['type'], sessionID = 'ses_agent'): WorkEvent {
  return { type, data: { sessionID } };
}
