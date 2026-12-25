import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { type TestContext, describe, it } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import type { OpencodeGateway } from '#main/agents/application/ports.ts';
import { listCredentialIds } from '#main/agents/domain/model-providers.ts';
import { FAKE_OPENCODE, writeFakeProgram } from '#test-support/fake-binaries.ts';
import { createFakeClaudeCode } from '#test-support/fake-claude-code.ts';
import { createFakeOpencodeRecord } from '#test-support/fake-opencode-calls.ts';
import { itParam } from '#test-support/it-param.ts';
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

const REQUEST_POLL_MS = 20;
// Another config than '{}': the helper server that has the first one is replaced for a call that gives the second.
const OLLAMA_CONFIG = JSON.stringify({ providers: { ollama: { models: {} } } });

type ReadOfFolder = (opencode: OpencodeGateway, directory: string) => Promise<unknown>;

// The data that several callers can want at the same time, with the first request that OpenCode gets for it.
const SHARED_READS: Array<{ title: string; route: string; isOfFolder: boolean; read: ReadOfFolder; readByAnother?: ReadOfFolder }> = [
  {
    title: 'the config of a folder',
    route: 'GET /api/config',
    isOfFolder: true,
    read: (opencode, directory) => opencode.fetchMcpServers(directory),
    readByAnother: (opencode, directory) => opencode.fetchMcpServerEntries(directory),
  },
  { title: 'the sign-ins', route: 'GET /api/integration', isOfFolder: false, read: (opencode) => opencode.listProviderAccounts() },
  {
    title: 'the last sessions of a repository',
    route: 'GET /api/location',
    isOfFolder: true,
    read: (opencode, directory) => opencode.listSessions(directory, 20),
  },
];

const countServers = (calls: string[][]) => calls.filter(([command]) => command === 'serve').length;
const countCalls = (calls: string[][], route: string) => calls.filter(([method, apiPath]) => `${method} ${apiPath}` === route).length;

// Starts the helper server, for the first call, a minute ago.
async function startHelperInThePast(context: TestContext, opencode: OpencodeGateway): Promise<void> {
  context.mock.timers.enable({ apis: ['Date'], now: Date.now() - 60_000 });
  await opencode.waitForDatabase();
  context.mock.timers.reset();
}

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

  it('lists the models again on the same server, and on a new one for a refresh', async (context) => {
    const { opencode, readCalls } = setUpOpencode();
    await startHelperInThePast(context, opencode);
    await opencode.listModels('{}');
    await opencode.listModels('{}');
    const serverCount = countServers(readCalls());

    const models = await opencode.listModels('{}', { refresh: true });

    assert.deepEqual(
      { serverCount, serverCountAfterRefresh: countServers(readCalls()), modelCount: models.length },
      { serverCount: 1, serverCountAfterRefresh: 2, modelCount: 2 },
    );
  });

  it('refreshes the models on the same server when it has just started', async () => {
    const { opencode, readCalls } = setUpOpencode();

    const lists = await Promise.all([opencode.listModels('{}'), opencode.listModels('{}', { refresh: true })]);

    assert.deepEqual(
      { modelCounts: lists.map((models) => models.length), serverCount: countServers(readCalls()) },
      { modelCounts: [2, 2], serverCount: 1 },
    );
  });

  it('starts the helper server in the home folder, and frees it once the database is set up', async () => {
    const { binaryPath, listServerFolders, listServerStates } = createObservedOpencode();
    const homedir = createTemporaryDirectory();
    const { opencode } = setUpOpencode({ binaryPath, homedir });
    await opencode.waitForDatabase();

    await opencode.listModels(OLLAMA_CONFIG);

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

  itParam(
    'asks OpenCode once for ${value.title} that two callers want at the same time',
    SHARED_READS,
    async ({ route, read, readByAnother = read }) => {
      const { opencode, readCalls } = setUpOpencode();
      const project = createTemporaryDirectory();

      await Promise.all([read(opencode, project), readByAnother(opencode, project)]);

      assert.equal(countCalls(readCalls(), route), 1);
    },
  );

  itParam(
    'asks OpenCode for ${value.title} once for each folder that callers want at the same time',
    SHARED_READS.filter(({ isOfFolder }) => isOfFolder),
    async ({ route, read }) => {
      const { opencode, readCalls } = setUpOpencode();

      await Promise.all([read(opencode, createTemporaryDirectory()), read(opencode, createTemporaryDirectory())]);

      assert.equal(countCalls(readCalls(), route), 2);
    },
  );

  itParam(
    'asks OpenCode again for ${value.title} when a caller wants it after the first request',
    SHARED_READS,
    async ({ route, read }) => {
      const { opencode, readCalls } = setUpOpencode({ extraEnv: { DEVAIM_FAKE_OPENCODE_STALLED_ROUTE: route } });
      const project = createTemporaryDirectory();
      const waitForRequests = async (count: number) => {
        while (countCalls(readCalls(), route) < count) await setTimeout(REQUEST_POLL_MS);
      };
      read(opencode, project).catch(() => {});
      await waitForRequests(1);

      read(opencode, project).catch(() => {});

      await waitForRequests(2);
    },
    { timeout: 5_000 },
  );

  it('asks OpenCode once for the sign-ins that a caller wants while another one waits for the plugins', async () => {
    const { opencode, readCalls } = setUpOpencode({ extraEnv: { DEVAIM_FAKE_OPENCODE_PLUGINS_DELAY_MS: '1000' } });
    await opencode.waitForDatabase();
    const first = opencode.listProviderAccounts();
    await setTimeout(REQUEST_POLL_MS);

    await Promise.all([first, opencode.listProviderAccounts()]);

    assert.equal(countCalls(readCalls(), 'GET /api/integration'), 1);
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

  it('lists as many sessions as asked, more than the 50 that OpenCode gives by default', async () => {
    const directory = createTemporaryDirectory();
    const sessions = Array.from({ length: 320 }, (_, index) => ({
      id: `ses_${index}`,
      time: { created: index, updated: index },
      location: { directory },
    }));
    const { opencode } = setUpOpencode({ sessions });

    const listed = await opencode.listSessions(directory, 300);

    assert.deepEqual({ count: listed.length, last: listed.at(-1)?.id }, { count: 300, last: 'ses_20' });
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
    await opencode.listModels(OLLAMA_CONFIG);

    await opencode.fetchIntegrationMethods('openai');
    await opencode.connectProviderWithKey('openai', 'sk-openai');
    const oauth = await opencode.startProviderOAuth('openai', 'chatgpt-token-sharing');
    await oauth.complete('CODE-42');
    oauth.close();
    await opencode.logOut(listCredentialIds(await opencode.listProviderAccounts(), 'openai'));
    const accounts = await opencode.listProviderAccounts();
    await opencode.listModels(OLLAMA_CONFIG);

    assert.deepEqual({ accounts, serverCount: countServers(readCalls()) }, { accounts: [], serverCount: 1 });
  });

  it('makes the calls for a project on the server that lists the models with the config of devaim', async () => {
    const { opencode, readCalls } = setUpOpencode();
    const directory = createTemporaryDirectory();
    await opencode.listModels(OLLAMA_CONFIG);

    await opencode.fetchMcpServers(directory);
    const sessionId = await opencode.createSession(directory, null);
    await opencode.updateSessionModel(sessionId, () => null);
    await opencode.moveSession(sessionId, createTemporaryDirectory());
    await opencode.listSessions(directory, 20);
    await opencode.deleteSession(sessionId);

    assert.equal(countServers(readCalls()), 1);
  });

  it('ends a sign-in on the server that started it, once devaim has replaced it, then ends that server', async (context) => {
    const { binaryPath, listServerStates } = createObservedOpencode();
    const { opencode } = setUpOpencode({ binaryPath, extraEnv: { DEVAIM_FAKE_OAUTH_COMPLETE_DELAY_MS: 'never' } });
    const oauth = await opencode.startProviderOAuth('openai', 'chatgpt-token-sharing');
    await oauth.poll();
    await opencode.listModels(OLLAMA_CONFIG);
    await oauth.complete('CODE-42');
    const { status } = await oauth.poll();
    const statesDuringSignIn = listServerStates();

    oauth.close();

    await context.waitFor(() => assert.deepEqual(listServerStates(), [false, true]));
    assert.deepEqual({ status, statesDuringSignIn }, { status: 'complete', statesDuringSignIn: [true, true] });
  });

  it('frees the server when a sign-in cannot start, so that it ends once devaim has replaced it', async () => {
    const { binaryPath, listServerStates } = createObservedOpencode();
    const extraEnv = { DEVAIM_FAKE_OPENCODE_FAILING_ROUTE: 'POST /api/integration/openai/connect/oauth' };
    const { opencode } = setUpOpencode({ binaryPath, extraEnv });
    await assert.rejects(() => opencode.startProviderOAuth('openai', 'chatgpt-token-sharing'), /OpenCode answered 500/);

    await opencode.listModels(OLLAMA_CONFIG);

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
