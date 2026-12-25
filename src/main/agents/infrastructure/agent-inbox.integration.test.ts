import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { UserFacingError } from '#shared/errors.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import type { AgentInbox } from '../application/ports.ts';
import { AGENT_INBOX_VARIABLE, ANSWER_EXTENSION, MESSAGE_EXTENSION, TAKEN_EXTENSION } from './plugins/agent-message-plugin.ts';
import { createAgentInbox } from './agent-inbox.ts';

const PROJECT_ID = 'project-1';
const MESSAGE = { sessionId: 'ses_main', text: 'Fix the count.\nThen run the tests.' };

describe('createAgentInbox', () => {
  it('opens an empty inbox, that only the user can read, out of the ones of the other projects', () => {
    const directory = createTemporaryDirectory();
    const inbox = createAgentInbox({ directory: () => directory });
    const other = openFolder(inbox, 'project-2');
    fs.writeFileSync(path.join(other, 'kept.json'), '{}');
    fs.writeFileSync(path.join(openFolder(inbox), 'old.json'), '{}');

    const opened = openFolder(inbox);

    assert.deepEqual(
      { opened, files: fs.readdirSync(opened), mode: fs.statSync(opened).mode & 0o777, others: fs.readdirSync(other) },
      { opened: path.join(directory, PROJECT_ID), files: [], mode: 0o700, others: ['kept.json'] },
    );
  });

  it('gives the message to the agent, and leaves no file once the agent took it', async () => {
    const { inbox, folder } = openInbox();

    const sending = inbox.send(PROJECT_ID, MESSAGE);
    const { file, message } = await takeNextMessage(folder);
    fs.writeFileSync(`${file}${ANSWER_EXTENSION}`, JSON.stringify({ error: null }));
    await sending;

    assert.deepEqual({ message, files: fs.readdirSync(folder) }, { message: MESSAGE, files: [] });
  });

  it('says why the agent refused the message', async () => {
    const { inbox, folder } = openInbox();

    const sending = inbox.send(PROJECT_ID, MESSAGE);
    const refused = assert.rejects(sending, new UserFacingError('errors.agents.messageRefused', { reason: 'Session not found' }));
    const { file } = await takeNextMessage(folder);
    fs.writeFileSync(`${file}${ANSWER_EXTENSION}`, JSON.stringify({ error: 'Session not found' }));

    await refused;
    assert.deepEqual(fs.readdirSync(folder), []);
  });

  it('takes back a message that no agent takes in time, so that it never arrives later', async () => {
    const { inbox, folder } = openInbox({ timeoutMs: 100 });

    await assert.rejects(inbox.send(PROJECT_ID, MESSAGE), new UserFacingError('errors.agents.messageNotTaken'));

    assert.deepEqual(fs.readdirSync(folder), []);
  });

  it('waits no longer for a message that is gone, as the agent started again meanwhile', async () => {
    const { inbox } = openInbox({ timeoutMs: 1000 });

    const startedAt = Date.now();
    const refused = assert.rejects(inbox.send(PROJECT_ID, MESSAGE), new UserFacingError('errors.agents.messageNotTaken'));
    inbox.open(PROJECT_ID);
    await refused;

    assert.ok(Date.now() - startedAt < 1900, 'it waited a second time');
  });

  it('waits longer for the answer to a message taken at the last moment', async () => {
    const { inbox, folder } = openInbox({ timeoutMs: 300 });

    const sending = inbox.send(PROJECT_ID, MESSAGE);
    const { file } = await takeNextMessage(folder);
    await setTimeout(400);
    fs.writeFileSync(`${file}${ANSWER_EXTENSION}`, JSON.stringify({ error: null }));

    await assert.doesNotReject(sending);
  });
});

function openInbox({ timeoutMs = 5000 }: { timeoutMs?: number } = {}) {
  const directory = createTemporaryDirectory();
  const inbox = createAgentInbox({ directory: () => directory, timeoutMs });
  return { inbox, folder: openFolder(inbox) };
}

function openFolder(inbox: AgentInbox, projectId = PROJECT_ID): string {
  return inbox.open(projectId)[AGENT_INBOX_VARIABLE] ?? '';
}

// Takes a message as the plugin does.
async function takeNextMessage(folder: string): Promise<{ file: string; message: unknown }> {
  for (;;) {
    const name = fs.readdirSync(folder).find((candidate) => candidate.endsWith(MESSAGE_EXTENSION));
    if (name) {
      const file = path.join(folder, path.basename(name, MESSAGE_EXTENSION));
      fs.renameSync(`${file}${MESSAGE_EXTENSION}`, `${file}${TAKEN_EXTENSION}`);
      return { file, message: JSON.parse(fs.readFileSync(`${file}${TAKEN_EXTENSION}`, 'utf8')) };
    }
    await setTimeout(10);
  }
}
