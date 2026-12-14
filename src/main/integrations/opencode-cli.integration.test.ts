import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { FAKE_BIN_DIRECTORY } from '#test-support/fake-binaries.ts';
import { createFakeOpencodeRecord } from '#test-support/fake-opencode-calls.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createOpencodeCli } from './opencode-cli.ts';

function setUpOpencode({ binaryPath = path.join(FAKE_BIN_DIRECTORY, 'opencode'), sessions = [] as unknown[] } = {}) {
  const configHome = createTemporaryDirectory();
  const sessionsPath = path.join(configHome, 'opencode-sessions.json');
  fs.writeFileSync(sessionsPath, JSON.stringify(sessions));
  const record = createFakeOpencodeRecord();
  const opencode = createOpencodeCli({
    binaryPath,
    homedir: createTemporaryDirectory(),
    environment: () => ({
      XDG_CONFIG_HOME: configHome,
      DEVAIM_FAKE_OPENCODE_RECORD: record.recordPath,
      DEVAIM_FAKE_OPENCODE_SESSIONS: sessionsPath,
    }),
  });
  return { opencode, configHome, readCalls: record.readCalls };
}

describe('createOpencodeCli', () => {
  it('lists the models of a private OpenCode server once its plugins have loaded them all, with their names and efforts', async () => {
    const { opencode } = setUpOpencode();

    const models = await opencode.listModels('{}');

    assert.deepEqual(models, [
      { id: 'anthropic/claude-opus-5-5', name: 'Claude Opus 5.5', providerId: 'anthropic', variants: ['high', 'max'] },
      { id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai', variants: ['low', 'medium', 'high'] },
    ]);
  });

  it('says why the model list failed when OpenCode cannot start its server', async () => {
    const { opencode } = setUpOpencode({ binaryPath: path.join(createTemporaryDirectory(), 'missing-opencode') });

    const act = () => opencode.listModels('{}');

    await assert.rejects(act, /ENOENT/);
  });

  it('reads the MCP servers of the OpenCode config on a private server', async () => {
    const { opencode, configHome, readCalls } = setUpOpencode();
    const sentry = { type: 'remote', url: 'https://mcp.sentry.dev/mcp' };
    fs.mkdirSync(path.join(configHome, 'opencode'));
    fs.writeFileSync(path.join(configHome, 'opencode', 'opencode.json'), JSON.stringify({ mcp: { servers: { sentry } } }));

    const servers = await opencode.fetchMcpServers(createTemporaryDirectory());

    assert.deepEqual(
      { servers, calls: readCalls() },
      {
        servers: { sentry },
        calls: [
          ['serve', '--stdio', '--port', '0'],
          ['GET', '/api/config'],
        ],
      },
    );
  });

  it('lists and deletes the sessions of a folder on a private server', async () => {
    const { opencode, readCalls } = setUpOpencode();
    const directory = createTemporaryDirectory();

    await opencode.listSessions(directory, 20);
    await opencode.deleteSession('ses_main', directory);

    assert.deepEqual(readCalls(), [
      ['session', 'list', '--format', 'json', '-n', '20', '--standalone'],
      ['session', 'delete', 'ses_main', '--standalone'],
    ]);
  });

  it('switches the model of a session only when the new model differs', async () => {
    const opus = { providerID: 'anthropic', id: 'claude-opus-4-5', variant: 'high' };
    const vertexOpus = { providerID: 'google-vertex', id: 'claude-opus-5-5@default', variant: 'max' };
    const { opencode, readCalls } = setUpOpencode({ sessions: [{ id: 'ses_main', title: 'Fix the invite', model: opus }] });
    const seenModels: unknown[] = [];

    await opencode.updateSessionModel('ses_main', (current) => (seenModels.push(current), vertexOpus));
    await opencode.updateSessionModel('ses_main', (current) => (seenModels.push(current), null));

    assert.deepEqual(
      { seenModels, switches: readCalls().filter(([method]) => method === 'POST') },
      { seenModels: [opus, vertexOpus], switches: [['POST', '/api/session/ses_main/model', JSON.stringify({ model: vertexOpus })]] },
    );
  });

  it('reads the session list in the JSON shape of OpenCode 2.5.1', async () => {
    const { opencode } = setUpOpencode();

    const sessions = await opencode.listSessions(createTemporaryDirectory(), 20);

    assert.deepEqual(sessions, [
      {
        id: 'ses_d8bc418ceffe9YzL4LEHAk59uV',
        title: 'Scheduled: Monday release',
        updated: 1797246412807,
        created: 1797246412601,
        projectId: '63b80cdb6cf409db6d199f1dee8b127fe049a1b9',
        directory: '/Users/demo/code/acme',
      },
    ]);
  });
});
