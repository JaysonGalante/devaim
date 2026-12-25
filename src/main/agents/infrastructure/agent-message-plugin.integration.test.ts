import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { UserFacingError } from '#shared/errors.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { AGENT_INBOX_VARIABLE } from '../domain/agent-message.ts';
import { createAgentInbox } from './agent-inbox.ts';
import { writeAgentMessagePlugin } from './agent-message-plugin.ts';

interface Prompt {
  id?: string;
  sessionID: string;
  text: string;
}

interface PluginDefinition {
  id: string;
  setup(context: unknown): () => void;
}

const PROJECT_ID = 'project-1';
const MESSAGE = { sessionId: 'ses_project', text: 'Fix the count.\nThen run the tests.' };
const STOP = { type: 'session.execution.interrupted', data: { sessionID: 'ses_project', reason: 'user' } };

describe('writeAgentMessagePlugin', { timeout: 30_000 }, () => {
  it('queues the message in the session of the project, once, however many folders OpenCode loads', async () => {
    const { inbox, loadCopy } = openAgent();
    const [first, second] = [setUpPlugin(await loadCopy()), setUpPlugin(await loadCopy())];

    await inbox.send(PROJECT_ID, MESSAGE);

    assert.deepEqual([...first.prompts, ...second.prompts], [{ sessionID: 'ses_project', text: MESSAGE.text }]);
  });

  itParam(
    'queues the message in the session that the user wrote in last, not in the one where ${value.label}',
    [
      { label: 'a sub-agent works', session: 'ses_child', itemType: 'user' },
      { label: 'OpenCode tells that a command of the background ended', session: 'ses_old', itemType: 'synthetic' },
    ],
    async ({ session, itemType }) => {
      const { inbox, loadCopy } = openAgent();
      const { prompts, writeIn } = setUpPlugin(await loadCopy(), { parents: { ses_child: 'ses_new' } });

      await writeIn('ses_old');
      await writeIn('ses_new');
      await writeIn(session, itemType);
      await inbox.send(PROJECT_ID, MESSAGE);

      assert.deepEqual(prompts, [{ sessionID: 'ses_new', text: MESSAGE.text }]);
    },
  );

  it('follows the user to the folder that OpenCode loads later', async () => {
    const { inbox, loadCopy } = openAgent();
    const first = setUpPlugin(await loadCopy());
    await first.writeIn('ses_new');
    first.cleanUp();
    const second = setUpPlugin(await loadCopy());

    await inbox.send(PROJECT_ID, MESSAGE);

    assert.deepEqual(second.prompts, [{ sessionID: 'ses_new', text: MESSAGE.text }]);
  });

  it('goes back to the session of the project once the user deleted the one they wrote in last', async () => {
    const { inbox, loadCopy } = openAgent();
    const { prompts, writeIn, deleteSession } = setUpPlugin(await loadCopy());
    await writeIn('ses_new');
    deleteSession('ses_new');

    await inbox.send(PROJECT_ID, MESSAGE);

    assert.deepEqual(prompts, [{ sessionID: 'ses_project', text: MESSAGE.text }]);
  });

  itParam(
    '${value.label}',
    [
      { label: 'starts the agent on the waiting message once the user stopped it', events: [STOP], isRestarted: true },
      {
        label: 'leaves the agent stopped when OpenCode stopped it',
        events: [{ ...STOP, data: { ...STOP.data, reason: 'shutdown' } }],
        isRestarted: false,
      },
      {
        label: 'leaves the agent alone when the user stopped another session',
        events: [{ ...STOP, data: { ...STOP.data, sessionID: 'ses_other' } }],
        isRestarted: false,
      },
      {
        label: 'leaves the agent stopped once the user took the message back',
        events: [{ type: 'session.inbox.cancelled', data: { inboxID: 'msg_1' } }, STOP],
        isRestarted: false,
      },
      {
        label: 'leaves the agent stopped once the message has arrived',
        events: [{ type: 'session.inbox.delivered', data: { inboxID: 'msg_1' } }, STOP],
        isRestarted: false,
      },
    ],
    async ({ events, isRestarted }) => {
      const { inbox, loadCopy } = openAgent();
      const { prompts, emit } = setUpPlugin(await loadCopy());
      await inbox.send(PROJECT_ID, MESSAGE);

      for (const event of events) await emit(event);

      const sent = { sessionID: 'ses_project', text: MESSAGE.text };
      assert.deepEqual(prompts, isRestarted ? [sent, { ...sent, id: 'msg_1' }] : [sent]);
    },
  );

  it('starts the agent once after a stop, however many folders OpenCode loads', async () => {
    const { inbox, loadCopy } = openAgent();
    const copies = [setUpPlugin(await loadCopy())];
    await inbox.send(PROJECT_ID, MESSAGE);
    copies.push(setUpPlugin(await loadCopy()));

    for (const { emit } of copies) await emit(STOP);

    assert.equal(copies.flatMap(({ prompts }) => prompts).filter(({ id }) => id === 'msg_1').length, 1);
  });

  it('leaves the agent stopped when only a message of the user waits', async () => {
    const { loadCopy } = openAgent();
    const { prompts, writeIn, emit } = setUpPlugin(await loadCopy());
    await writeIn('ses_project');

    await emit(STOP);

    assert.deepEqual(prompts, []);
  });

  it('goes on following the user after an event that it cannot read', async () => {
    const { inbox, loadCopy } = openAgent();
    const { prompts, emit, writeIn } = setUpPlugin(await loadCopy());

    await emit({ type: 'session.inbox.enqueued', data: { sessionID: 'ses_old' } });
    await writeIn('ses_new');
    await inbox.send(PROJECT_ID, MESSAGE);

    assert.deepEqual(prompts, [{ sessionID: 'ses_new', text: MESSAGE.text }]);
  });

  it('says that no session is open when the user deleted them all', async () => {
    const { inbox, loadCopy } = openAgent();
    const { prompts } = setUpPlugin(await loadCopy());

    const sending = inbox.send(PROJECT_ID, { ...MESSAGE, sessionId: null });

    await assert.rejects(sending, new UserFacingError('errors.agents.noSessionOpen'));
    assert.deepEqual(prompts, []);
  });

  it('answers with the reason when OpenCode refuses the message', async () => {
    const { inbox, loadCopy } = openAgent();
    setUpPlugin(await loadCopy(), { refusal: new Error('Session not found') });

    const sending = inbox.send(PROJECT_ID, MESSAGE);

    await assert.rejects(sending, new UserFacingError('errors.agents.messageRefused', { reason: 'Session not found' }));
  });

  it('leaves the messages to the agent when the agent runs another OpenCode in its shell', async () => {
    const { inbox, folder, loadCopy } = openAgent({ timeoutMs: 600 });
    fs.writeFileSync(path.join(folder, 'owner'), String(process.ppid));
    const { prompts } = setUpPlugin(await loadCopy());

    await assert.rejects(inbox.send(PROJECT_ID, MESSAGE), new UserFacingError('errors.agents.messageNotTaken'));

    assert.deepEqual(prompts, []);
  });

  it('takes nothing once the agent starts again on an inbox emptied for it', async () => {
    const { inbox, loadCopy } = openAgent({ timeoutMs: 600 });
    const { prompts } = setUpPlugin(await loadCopy());
    inbox.open(PROJECT_ID);

    await assert.rejects(inbox.send(PROJECT_ID, MESSAGE), new UserFacingError('errors.agents.messageNotTaken'));

    assert.deepEqual(prompts, []);
  });

  it('takes nothing once OpenCode unloads it', async () => {
    const { inbox, loadCopy } = openAgent({ timeoutMs: 600 });
    const plugin = await loadCopy();
    const { prompts, cleanUp } = setUpPlugin(plugin);
    cleanUp();

    await assert.rejects(inbox.send(PROJECT_ID, MESSAGE), new UserFacingError('errors.agents.messageNotTaken'));

    assert.deepEqual({ prompts, id: plugin.id }, { prompts: [], id: 'devaim.agent-messages' });
  });
});

function openAgent({ timeoutMs = 5000 }: { timeoutMs?: number } = {}) {
  const directory = createTemporaryDirectory();
  const inbox = createAgentInbox({ directory: () => directory, timeoutMs });
  const folder = inbox.open(PROJECT_ID);
  const pluginUrl = writeAgentMessagePlugin(path.join(createTemporaryDirectory(), 'devaim-agent-messages'));
  let copies = 0;
  return {
    inbox,
    folder,
    // Loads the plugin as OpenCode does for each folder that it opens: a copy of the module, which reads its inbox then.
    async loadCopy(): Promise<PluginDefinition> {
      process.env[AGENT_INBOX_VARIABLE] = folder;
      try {
        const module = (await import(`${pluginUrl}/index.js?copy=${++copies}`)) as { default: PluginDefinition };
        return module.default;
      } finally {
        delete process.env[AGENT_INBOX_VARIABLE];
      }
    },
  };
}

// Sets a copy of the plugin up on a stand-in for OpenCode, which gives the ids msg_1, msg_2… to the messages it queues.
function setUpPlugin(plugin: PluginDefinition, { parents = {}, refusal }: { parents?: Record<string, string>; refusal?: Error } = {}) {
  const prompts: Prompt[] = [];
  const deletedSessions = new Set<string>();
  const subscription = Promise.withResolvers<void>();
  const queue: unknown[] = [];
  let wake = () => {};
  let lastNumber = 0;
  let isIdle = Promise.withResolvers<void>();

  async function* subscribe({ types, signal }: { types: string[]; signal: AbortSignal }) {
    signal.addEventListener('abort', () => wake());
    subscription.resolve();
    while (!signal.aborted) {
      const event = queue.shift() as { type: string } | undefined;
      if (event) {
        if (types.includes(event.type)) yield event;
        continue;
      }
      isIdle.resolve();
      await new Promise<void>((resolve) => (wake = resolve));
    }
  }

  // Resolves once the plugin has reacted to the event.
  async function emit(event: unknown): Promise<void> {
    await subscription.promise;
    isIdle = Promise.withResolvers<void>();
    queue.push(event);
    wake();
    await isIdle.promise;
  }

  const enqueue = (sessionID: string, text: string, type = 'user') => {
    const inboxID = `msg_${++lastNumber}`;
    return { inboxID, reaction: emit({ type: 'session.inbox.enqueued', data: { sessionID, inboxID, item: { type, payload: { text } } } }) };
  };

  const cleanUp = plugin.setup({
    event: { subscribe },
    session: {
      get: async ({ sessionID }: { sessionID: string }) => {
        if (deletedSessions.has(sessionID)) throw new Error('Session not found');
        return { id: sessionID, parentID: parents[sessionID] };
      },
      prompt: async (prompt: Prompt) => {
        if (refusal) throw refusal;
        prompts.push(prompt);
        if (prompt.id) return { id: prompt.id };
        const { inboxID, reaction } = enqueue(prompt.sessionID, prompt.text);
        await reaction;
        return { id: inboxID };
      },
    },
  });
  after(cleanUp);
  return {
    prompts,
    cleanUp,
    emit,
    writeIn: (sessionID: string, itemType?: string) => enqueue(sessionID, 'Hello', itemType).reaction,
    deleteSession: (sessionID: string) => void deletedSessions.add(sessionID),
  };
}
