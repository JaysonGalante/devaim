import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { UserFacingError } from '#shared/errors.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createAgentInbox } from '../agent-inbox.ts';
import plugin, { AGENT_INBOX_VARIABLE, type AgentContext, type AgentSessions } from './agent-message-plugin.ts';

type Plugin = typeof plugin;

const PROJECT_ID = 'project-1';
// The plugin reads its inbox every 250 ms.
const SEVERAL_READS_MS = 900;
const MESSAGE = { sessionId: 'ses_project', text: 'Fix the count.\nThen run the tests.' };

describe('the plugin that takes the messages of devaim', { timeout: 30_000 }, () => {
  it('takes a message once, however many folders OpenCode loads and however long the message stays, then answers', async () => {
    const { folder, setUp } = openAgent();
    const [first, second] = [setUp(await loadCopy(1)), setUp(await loadCopy(2))];

    fs.writeFileSync(path.join(folder, 'one.json'), JSON.stringify(MESSAGE));
    await setTimeout(SEVERAL_READS_MS);

    assert.deepEqual(
      { prompts: [...first.prompts, ...second.prompts], files: fs.readdirSync(folder).sort() },
      { prompts: [{ sessionID: 'ses_project', text: MESSAGE.text }], files: ['one.answer', 'one.taken', 'owner'] },
    );
  });

  it('follows the user to the folder that OpenCode loads later, and goes on after an event that it cannot read', async () => {
    const { inbox, setUp } = openAgent();
    const first = setUp(await loadCopy(1));
    await first.emit({ type: 'session.inbox.enqueued', data: {} });
    await first.emit({
      type: 'session.inbox.enqueued',
      data: { sessionID: 'ses_new', inboxID: 'msg_user', item: { type: 'user', payload: { text: 'Hello' } } },
    });
    first.cleanUp();
    const second = setUp(await loadCopy(2));

    await inbox.send(PROJECT_ID, MESSAGE);

    assert.deepEqual(second.prompts, [{ sessionID: 'ses_new', text: MESSAGE.text }]);
  });

  it('says why OpenCode refuses the message', async () => {
    const { inbox, setUp } = openAgent();
    setUp(plugin, { refusal: new Error('Session not found') });

    const sending = inbox.send(PROJECT_ID, MESSAGE);

    await assert.rejects(sending, new UserFacingError('errors.agents.messageRefused', { reason: 'Session not found' }));
  });

  it('says that no session is open when the user deleted them all', async () => {
    const { inbox, setUp } = openAgent();
    setUp(plugin);

    const sending = inbox.send(PROJECT_ID, { ...MESSAGE, sessionId: null });

    await assert.rejects(sending, new UserFacingError('errors.agents.noSessionOpen'));
  });

  it('leaves the messages to the agent when the agent runs another OpenCode in its shell', async () => {
    const { inbox, folder, setUp } = openAgent({ timeoutMs: 600 });
    fs.writeFileSync(path.join(folder, 'owner'), String(process.ppid));
    const { prompts } = setUp(plugin);

    await assert.rejects(inbox.send(PROJECT_ID, MESSAGE), new UserFacingError('errors.agents.messageNotTaken'));

    assert.deepEqual(prompts, []);
  });

  it('takes nothing once the agent starts again on an inbox emptied for it', async () => {
    const { inbox, setUp } = openAgent({ timeoutMs: 600 });
    const { prompts } = setUp(plugin);
    inbox.open(PROJECT_ID);

    await assert.rejects(inbox.send(PROJECT_ID, MESSAGE), new UserFacingError('errors.agents.messageNotTaken'));

    assert.deepEqual(prompts, []);
  });

  it('takes nothing once OpenCode unloads it', async () => {
    const { inbox, setUp } = openAgent({ timeoutMs: 600 });
    const { prompts, cleanUp } = setUp(plugin);
    cleanUp();

    await assert.rejects(inbox.send(PROJECT_ID, MESSAGE), new UserFacingError('errors.agents.messageNotTaken'));

    assert.deepEqual(prompts, []);
  });
});

function openAgent({ timeoutMs = 5000 }: { timeoutMs?: number } = {}) {
  const directory = createTemporaryDirectory();
  const inbox = createAgentInbox({ directory: () => directory, timeoutMs });
  const variables = inbox.open(PROJECT_ID);
  const setUp = (copy: Plugin, options?: { refusal?: Error }) => setUpPlugin(copy, variables, options);
  return { inbox, folder: variables[AGENT_INBOX_VARIABLE] ?? '', setUp };
}

// OpenCode loads a copy of the module for each folder that it opens.
async function loadCopy(copy: number): Promise<Plugin> {
  return ((await import(new URL(`./agent-message-plugin.ts?copy=${copy}`, import.meta.url).href)) as { default: Plugin }).default;
}

// Sets the plugin up on a stand-in for OpenCode, with the variables that devaim gives to the agent.
function setUpPlugin(copy: Plugin, variables: Record<string, string>, { refusal }: { refusal?: Error } = {}) {
  const prompts: Array<Parameters<AgentSessions['prompt']>[0]> = [];
  const queue: unknown[] = [];
  let wake = () => {};
  let markRead = () => {};

  async function* subscribe({ signal }: { signal: AbortSignal }) {
    signal.addEventListener('abort', () => wake());
    while (!signal.aborted) {
      if (queue.length > 0) yield queue.shift();
      else {
        markRead();
        await new Promise<void>((resolve) => (wake = resolve));
      }
    }
  }

  const context = {
    event: { subscribe },
    session: {
      get: async () => ({}),
      prompt: async (prompt: (typeof prompts)[number]) => {
        if (refusal) throw refusal;
        prompts.push(prompt);
        return { id: `msg_${prompts.length}` };
      },
    },
  } as unknown as AgentContext;
  Object.assign(process.env, variables);
  const cleanUp = copy.setup(context);
  delete process.env[AGENT_INBOX_VARIABLE];
  after(cleanUp);
  return {
    prompts,
    cleanUp,
    // Resolves once the plugin has reacted to the event.
    emit(event: unknown): Promise<void> {
      const read = new Promise<void>((resolve) => (markRead = resolve));
      queue.push(event);
      wake();
      return read;
    },
  };
}
