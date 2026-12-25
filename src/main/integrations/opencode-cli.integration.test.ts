import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { listCredentialIds } from '#main/agents/domain/model-providers.ts';
import { FAKE_OPENCODE, writeFakeProgram } from '#test-support/fake-binaries.ts';
import { createFakeClaudeCode } from '#test-support/fake-claude-code.ts';
import { createFakeOpencodeRecord } from '#test-support/fake-opencode-calls.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createTestOpencode } from '#test-support/test-opencode.ts';

function setUpOpencode({
  binaryPath = FAKE_OPENCODE,
  sessions = [] as unknown[],
  accounts = [] as unknown[],
  claudeCode = 'missing' as 'missing' | 'signed-out' | 'signed-in',
  extraEnv = {} as Record<string, string>,
  homedir = createTemporaryDirectory(),
} = {}) {
  const configHome = createTemporaryDirectory();
  const sessionsPath = path.join(configHome, 'opencode-sessions.json');
  const accountsPath = path.join(configHome, 'opencode-accounts.json');
  fs.writeFileSync(sessionsPath, JSON.stringify(sessions));
  fs.writeFileSync(accountsPath, JSON.stringify(accounts));
  const claudeExecutable =
    claudeCode === 'missing' ? null : createFakeClaudeCode(createTemporaryDirectory(), { isSignedIn: claudeCode === 'signed-in' });
  const record = createFakeOpencodeRecord();
  const opencode = createTestOpencode({
    binaryPath,
    homedir,
    environment: () => ({
      XDG_CONFIG_HOME: configHome,
      DEVAIM_FAKE_OPENCODE_RECORD: record.recordPath,
      DEVAIM_FAKE_OPENCODE_SESSIONS: sessionsPath,
      DEVAIM_FAKE_OPENCODE_ACCOUNTS: accountsPath,
      ...(claudeExecutable && { OPENCODE_CLAUDE_PATH: claudeExecutable }),
      ...extraEnv,
    }),
  });
  return { opencode, configHome, sessionsPath, readCalls: record.readCalls };
}

const countServers = (calls: string[][]) => calls.filter(([command]) => command === 'serve').length;

function isRunning(processId: number): boolean {
  try {
    return process.kill(processId, 0);
  } catch {
    return false;
  }
}

// A fake OpenCode that tells the folder of each of its servers and whether it still runs, in the order of their start.
function createObservedOpencode() {
  const serversPath = path.join(createTemporaryDirectory(), 'servers');
  const listServers = () =>
    fs
      .readFileSync(serversPath, 'utf8')
      .trim()
      .split('\n')
      .map((line) => line.split(' '));
  return {
    binaryPath: writeFakeProgram(`echo "$$ $PWD" >> '${serversPath}'\nexec '${FAKE_OPENCODE}' "$@"`),
    listServerFolders: () => listServers().map(([, folder]) => folder),
    listServerStates: () => listServers().map(([processId]) => isRunning(Number(processId))),
  };
}

describe('createOpencodeCli', () => {
  it('lists the models of the helper server once its plugins have loaded them all, with their names and efforts', async () => {
    const { opencode } = setUpOpencode();

    const models = await opencode.listModels('{}');

    assert.deepEqual(models, [
      { id: 'anthropic/claude-opus-5-5', name: 'Claude Opus 5.5', providerId: 'anthropic', variants: ['high', 'max'] },
      { id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai', variants: ['low', 'medium', 'high'] },
    ]);
  });

  it('lists the models again on the same server, and on a new one for a refresh', async () => {
    const { opencode, readCalls } = setUpOpencode();
    await opencode.waitForDatabase();
    await opencode.listModels('{}');
    await opencode.listModels('{}');
    const serverCount = countServers(readCalls());

    const models = await opencode.listModels('{}', { refresh: true });

    assert.deepEqual(
      { serverCount, serverCountAfterRefresh: countServers(readCalls()), modelCount: models.length },
      { serverCount: 1, serverCountAfterRefresh: 2, modelCount: 2 },
    );
  });

  it('starts the helper server in the home folder, and frees it once the database is set up', async () => {
    const { binaryPath, listServerFolders, listServerStates } = createObservedOpencode();
    const homedir = createTemporaryDirectory();
    const { opencode } = setUpOpencode({ binaryPath, homedir });
    await opencode.waitForDatabase();

    await opencode.listModels('{}', { refresh: true });

    assert.deepEqual({ folders: listServerFolders(), states: listServerStates() }, { folders: [homedir, homedir], states: [false, true] });
  });

  it('says why the model list failed when OpenCode cannot start its server', async () => {
    const { opencode } = setUpOpencode({ binaryPath: path.join(createTemporaryDirectory(), 'missing-opencode') });

    const act = () => opencode.listModels('{}');

    await assert.rejects(act, /ENOENT/);
  });

  it('reads the MCP servers of the OpenCode config, those of the project included, on the helper server', async () => {
    const { opencode, configHome, readCalls } = setUpOpencode();
    const sentry = { type: 'remote', url: 'https://mcp.sentry.dev/mcp' };
    const linear = { type: 'remote', url: 'https://mcp.linear.app/mcp' };
    const project = createTemporaryDirectory();
    fs.mkdirSync(path.join(configHome, 'opencode'));
    fs.writeFileSync(path.join(configHome, 'opencode', 'opencode.json'), JSON.stringify({ mcp: { servers: { sentry } } }));
    fs.writeFileSync(path.join(project, 'opencode.json'), JSON.stringify({ mcp: { servers: { linear } } }));

    const servers = await opencode.fetchMcpServers(project);
    const entries = await opencode.fetchMcpServerEntries(project);

    assert.deepEqual(
      { servers, entries, calls: readCalls() },
      {
        servers: { sentry, linear },
        entries: {
          sentry: { config: sentry, sourcePath: path.join(configHome, 'opencode', 'opencode.json') },
          linear: { config: linear, sourcePath: path.join(project, 'opencode.json') },
        },
        calls: [
          ['serve', '--stdio', '--port', '0'],
          ['DELETE', '/api/debug/location'],
          ['GET', '/api/config'],
          ['DELETE', '/api/debug/location'],
          ['GET', '/api/config'],
        ],
      },
    );
  });

  it('reads the MCP servers on a new server when OpenCode fails to forget the folder', async () => {
    const { opencode, readCalls } = setUpOpencode({ extraEnv: { DEVAIM_FAKE_OPENCODE_FAILING_ROUTE: 'DELETE /api/debug/location' } });
    const linear = { type: 'remote', url: 'https://mcp.linear.app/mcp' };
    const project = createTemporaryDirectory();
    fs.writeFileSync(path.join(project, 'opencode.json'), JSON.stringify({ mcp: { servers: {} } }));
    await opencode.fetchMcpServers(project);
    const serverCount = countServers(readCalls());
    fs.writeFileSync(path.join(project, 'opencode.json'), JSON.stringify({ mcp: { servers: { linear } } }));

    const servers = await opencode.fetchMcpServers(project);

    assert.deepEqual({ servers, newServers: countServers(readCalls()) - serverCount }, { servers: { linear }, newServers: 1 });
  });

  it('lists and deletes the sessions of a folder on a private server', async () => {
    const { opencode, readCalls } = setUpOpencode();
    const directory = createTemporaryDirectory();

    await opencode.listSessions(directory, 20);
    await opencode.deleteSession('ses_main', directory);

    assert.deepEqual(readCalls(), [
      ['serve', '--stdio', '--port', '0'],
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

  it('creates a session in the given folder on the helper server, and gives it back once it has its model', async () => {
    const claudeOpus = { providerID: 'claude-agent', id: 'opus', variant: 'high' };
    const { opencode, sessionsPath, readCalls } = setUpOpencode();
    const directory = createTemporaryDirectory();

    const withoutModelId = await opencode.createSession(directory, null);
    const withModelId = await opencode.createSession(directory, claudeOpus);

    const savedSessions = JSON.parse(fs.readFileSync(sessionsPath, 'utf8')) as Array<{
      id: string;
      location: { directory: string };
      model?: unknown;
    }>;
    assert.deepEqual(
      {
        sessions: savedSessions.map(({ id, location, model }) => ({ id, directory: location.directory, model: model ?? null })),
        calls: readCalls(),
      },
      {
        sessions: [
          { id: withoutModelId, directory, model: null },
          { id: withModelId, directory, model: claudeOpus },
        ],
        calls: [
          ['serve', '--stdio', '--port', '0'],
          ['POST', '/api/session', JSON.stringify({ location: { directory } })],
          ['POST', '/api/session', JSON.stringify({ location: { directory } })],
          ['POST', `/api/session/${withModelId}/model`, JSON.stringify({ model: claudeOpus })],
        ],
      },
    );
  });

  it('sends the answers of a sign-in form, the code and the cancel of a sign-in, and the folder a session moves to', async () => {
    const { opencode, readCalls } = setUpOpencode();
    const directory = createTemporaryDirectory();
    const sessionId = await opencode.createSession(directory, null);
    const folder = createTemporaryDirectory();
    const enterprise = { deploymentType: 'enterprise', enterpriseUrl: 'acme.ghe.com' };

    await opencode.connectProviderWithKey('acme', 'sk-acme', { region: 'eu' });
    const oauth = await opencode.startProviderOAuth('github-copilot', 'device', enterprise);
    try {
      await oauth.complete('CODE-42');
      await oauth.cancel();
    } finally {
      oauth.close();
    }
    await opencode.moveSession(sessionId, folder);

    assert.deepEqual(
      readCalls().filter(([method]) => method === 'POST' || method === 'DELETE'),
      [
        ['POST', '/api/session', JSON.stringify({ location: { directory } })],
        ['POST', '/api/integration/acme/connect/key', JSON.stringify({ key: 'sk-acme', answer: { region: 'eu' } })],
        ['POST', '/api/integration/github-copilot/connect/oauth', JSON.stringify({ methodID: 'device', answer: enterprise })],
        ['POST', '/api/integration/github-copilot/connect/oauth/con_1/complete', JSON.stringify({ code: 'CODE-42' })],
        ['DELETE', '/api/integration/github-copilot/connect/oauth/con_1'],
        ['POST', `/api/session/${sessionId}/move`, JSON.stringify({ directory: folder })],
      ],
    );
  });

  it('makes a whole sign-in and the sign-out on one server, the one that lists the models with the config of devaim', async () => {
    const { opencode, readCalls } = setUpOpencode();
    const configContent = JSON.stringify({ providers: { ollama: { models: {} } } });
    await opencode.listModels(configContent);

    await opencode.fetchIntegrationMethods('openai');
    await opencode.connectProviderWithKey('openai', 'sk-openai');
    const oauth = await opencode.startProviderOAuth('openai', 'chatgpt-token-sharing');
    await oauth.complete('CODE-42');
    oauth.close();
    await opencode.logOut(listCredentialIds(await opencode.listProviderAccounts(), 'openai'));
    const accounts = await opencode.listProviderAccounts();
    await opencode.listModels(configContent);

    assert.deepEqual({ accounts, serverCount: countServers(readCalls()) }, { accounts: [], serverCount: 1 });
  });

  it('makes the calls for a project on the server that lists the models with the config of devaim', async () => {
    const { opencode, readCalls } = setUpOpencode();
    const directory = createTemporaryDirectory();
    await opencode.listModels(JSON.stringify({ providers: { ollama: { models: {} } } }));

    await opencode.fetchMcpServers(directory);
    const sessionId = await opencode.createSession(directory, null);
    await opencode.updateSessionModel(sessionId, () => null);
    await opencode.moveSession(sessionId, createTemporaryDirectory());

    assert.equal(countServers(readCalls()), 1);
  });

  it('ends a sign-in on the server that started it, once devaim has replaced it, then ends that server', async () => {
    const { binaryPath, listServerStates } = createObservedOpencode();
    const { opencode } = setUpOpencode({ binaryPath, extraEnv: { DEVAIM_FAKE_OAUTH_COMPLETE_DELAY_MS: 'never' } });
    const oauth = await opencode.startProviderOAuth('openai', 'chatgpt-token-sharing');
    await oauth.poll();
    await opencode.listModels('{}', { refresh: true });
    await oauth.complete('CODE-42');
    const { status } = await oauth.poll();
    const statesDuringSignIn = listServerStates();

    oauth.close();
    await opencode.listModels('{}');

    assert.deepEqual(
      { status, statesDuringSignIn, states: listServerStates() },
      { status: 'complete', statesDuringSignIn: [true, true], states: [false, true] },
    );
  });

  it('frees the server when a sign-in cannot start, so that it ends once devaim has replaced it', async () => {
    const { binaryPath, listServerStates } = createObservedOpencode();
    const extraEnv = { DEVAIM_FAKE_OPENCODE_FAILING_ROUTE: 'POST /api/integration/openai/connect/oauth' };
    const { opencode } = setUpOpencode({ binaryPath, extraEnv });
    await assert.rejects(() => opencode.startProviderOAuth('openai', 'chatgpt-token-sharing'), /OpenCode answered 500/);

    await opencode.listModels('{}', { refresh: true });

    assert.deepEqual(listServerStates(), [false, true]);
  });

  it('keeps the helper server after an error that OpenCode answered', async () => {
    const { opencode, readCalls } = setUpOpencode({ extraEnv: { DEVAIM_FAKE_OPENCODE_FAILING_ROUTE: 'GET /api/integration/openai' } });
    await assert.rejects(() => opencode.fetchIntegrationMethods('openai'), /OpenCode answered 500/);

    await opencode.fetchIntegrationMethods('github-copilot');

    assert.equal(countServers(readCalls()), 1);
  });

  it('waits past early free models until the chosen provider settles when listing models', async () => {
    const { opencode } = setUpOpencode({
      accounts: [
        {
          id: 'claude-agent',
          name: 'Claude Agent',
          connections: [{ type: 'credential', id: 'cred_1', label: 'Claude Agent', method: 'external' }],
        },
      ],
      extraEnv: { DEVAIM_FAKE_OPENCODE_FREE_MODELS: '1', OPENCODE_DISABLE_FREE_MODELS: '1' },
    });

    const models = await opencode.listModels('{}');

    assert.deepEqual(
      models.map((model) => model.id),
      ['anthropic/claude-opus-5-5', 'claude-agent/haiku', 'claude-agent/opus', 'claude-agent/sonnet', 'openai/gpt-5'],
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

  it('connects the Claude Code login on the helper server, and waits until OpenCode lists its models', async () => {
    const { opencode, readCalls } = setUpOpencode({ claudeCode: 'signed-in' });

    const result = await opencode.connectExternalLogin('claude-agent', 'claude-login');

    assert.deepEqual(
      {
        result,
        calls: readCalls(),
        modelsAfter: (await opencode.listModels('{}')).map(({ id }) => id),
        serverCountAfter: countServers(readCalls()),
      },
      {
        result: { isConnected: true },
        calls: [
          ['serve', '--stdio', '--port', '0'],
          ['POST', '/api/integration/claude-agent/connect/external', JSON.stringify({ methodID: 'claude-login' })],
        ],
        modelsAfter: ['anthropic/claude-opus-5-5', 'claude-agent/haiku', 'claude-agent/opus', 'claude-agent/sonnet', 'openai/gpt-5'],
        serverCountAfter: 1,
      },
    );
  });

  it('gives the problem that OpenCode reports when it cannot use the Claude Code login', async () => {
    const { opencode } = setUpOpencode({ claudeCode: 'signed-out' });

    const result = await opencode.connectExternalLogin('claude-agent', 'claude-login');

    assert.deepEqual(result, { isConnected: false, problem: 'Claude Code is not logged in. Run `claude auth login` in a terminal.' });
  });
});
