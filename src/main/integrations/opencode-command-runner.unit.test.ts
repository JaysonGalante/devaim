import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SessionModel } from '#main/agents/domain/session-model.ts';
import { itParam } from '#test-support/it-param.ts';
import { createCommandRunner } from './opencode-command-runner.ts';
import type { OpencodeServerApi } from './opencode-server.ts';

const OWN: SessionModel = { providerID: 'stub', id: 'own', variant: 'high' };
const CHOSEN: SessionModel = { providerID: 'stub', id: 'chosen' };
const OF_COMMAND: SessionModel = { providerID: 'stub', id: 'of-command', variant: 'default' };

// What happens in a session, in order. A command can have a model, which it leaves as it ends.
type Step = { does: 'command'; model?: SessionModel; userChooses?: SessionModel } | { does: 'user chooses'; model: SessionModel };

describe('createCommandRunner', () => {
  itParam(
    'gives the next message ${value.title}',
    [
      { title: 'the same model after a command that has none', first: OWN, steps: [{ does: 'command' }], expected: OWN, switches: 0 },
      {
        title: 'its own model after a command that has another one',
        first: OWN,
        steps: [{ does: 'command', model: OF_COMMAND }],
        expected: OWN,
        switches: 1,
      },
      {
        title: 'its own model after two commands that have others',
        first: OWN,
        steps: [
          { does: 'command', model: OF_COMMAND },
          { does: 'command', model: CHOSEN },
        ],
        expected: OWN,
        switches: 1,
      },
      {
        title: 'the model that the user chose while a command ran',
        first: OWN,
        steps: [{ does: 'command', userChooses: CHOSEN }],
        expected: CHOSEN,
        switches: 0,
      },
      {
        title: 'the model that the user chose while a command with another one ran',
        first: OWN,
        steps: [{ does: 'command', model: OF_COMMAND, userChooses: CHOSEN }],
        expected: CHOSEN,
        switches: 1,
      },
      {
        title: 'the model that the user chose after a command',
        first: OWN,
        steps: [
          { does: 'command', model: OF_COMMAND },
          { does: 'user chooses', model: CHOSEN },
        ],
        expected: CHOSEN,
        switches: 0,
      },
      {
        title: 'the model of the command when the session had none',
        first: undefined,
        steps: [{ does: 'command', model: OF_COMMAND }],
        expected: OF_COMMAND,
        switches: 0,
      },
    ] satisfies { title: string; first: SessionModel | undefined; steps: Step[]; expected: SessionModel; switches: number }[],
    async ({ first, steps, expected, switches }) => {
      const { runner, session, play } = setUp(first);
      for (const step of steps) await play(step);

      await runner.restoreModel();
      await runner.restoreModel();

      assert.deepEqual({ model: session.model, switches: session.switches }, { model: expected, switches });
    },
  );

  it('keeps the model that the user chose while devaim read the one of the session', async () => {
    const { runner, session, choose } = setUp(OWN);
    const running = runner.run({ name: 'review', words: '' }, '/worktrees/main');
    choose(CHOSEN);
    await running;

    await runner.restoreModel();

    assert.deepEqual(session.model, CHOSEN);
  });

  it('tries again with the next message when OpenCode could not put the model back', async () => {
    const { runner, session, play } = setUp(OWN);
    await play({ does: 'command', model: OF_COMMAND });
    session.isFailing = true;
    await assert.rejects(() => runner.restoreModel());
    session.isFailing = false;

    await runner.restoreModel();

    assert.deepEqual(session.model, OWN);
  });
});

function setUp(first: SessionModel | undefined) {
  const session = { model: first, switches: 0, isFailing: false };
  let step: Step | null = null;
  const api = {
    session: {
      // OpenCode answers a little later, with what it knew.
      get: () => {
        const { model } = session;
        return Promise.resolve({ model });
      },
      switchModel: async ({ model }: { model: SessionModel }) => {
        if (session.isFailing) throw new Error('OpenCode is busy.');
        session.model = model;
        session.switches += 1;
      },
      command: async () => {
        if (step?.does !== 'command') return;
        if (step.userChooses) choose(step.userChooses);
        if (step.model) session.model = step.model;
      },
    },
  } as unknown as OpencodeServerApi;
  const runner = createCommandRunner(api, 'ses_1');
  // As the harness does.
  const choose = (model: SessionModel) => {
    runner.noteModel(model);
    session.model = model;
  };
  const play = async (next: Step) => {
    step = next;
    if (next.does === 'command') await runner.run({ name: 'review', words: '' }, '/worktrees/main');
    else choose(next.model);
  };
  return { runner, session, play, choose };
}
