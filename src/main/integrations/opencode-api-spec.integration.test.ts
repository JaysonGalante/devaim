import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { OpenCode, type OpenCodeEvent } from '@opencode/client';
import { parseMcpServers } from '#main/agents/domain/opencode-mcp-servers.ts';
import { FAKE_OPENCODE } from '#test-support/fake-binaries.ts';
import { createFakeClaudeCode } from '#test-support/fake-claude-code.ts';
import { generateOpencodeExchange, generateOpencodeModel, generateOpencodeSession } from '#test-support/generators/opencode-api.ts';
import { itParam } from '#test-support/it-param.ts';
import {
  BUNDLED_OPENCODE,
  type OpencodeExchange,
  createOpencodeSpecChecker,
  readOpencodeApiSpec,
  recordOpencodeExchanges,
  startOpencodeServer,
} from '#test-support/opencode-api-spec.ts';
import { createTemporaryDirectory, runGit } from '#test-support/temporary.ts';
import { type OpencodeServerApi, waitForPlugins } from './opencode-server.ts';

// The fake OpenCode loads its plugins 300 ms after it starts, and lists all its models after 700 ms.
const USUAL_PLUGINS_DELAY_MS = 400;
const ALL_MODELS_DELAY_MS = 800;
const MISSING_SESSION = 'ses_missing';
const MISSING_ATTEMPT = 'con_missing';
// fetch refuses port 9 as a bad port, so a call there never gets an answer
const CLOSED_ADDRESS = 'http://127.0.0.1:9';
const LATE_ANSWER_MS = 200;
const SENTRY_URL = 'https://mcp.sentry.dev/mcp';
const LINEAR = { type: 'remote', url: 'https://mcp.linear.app/mcp' };
const DOCS = { type: 'local', command: ['docs-mcp'] };
const CLAUDE_OPUS = { providerID: 'claude-agent', id: 'opus', variant: 'high' };
const GPT_5 = { providerID: 'openai', id: 'gpt-5' };

// The path of each call of an API, such as 'integration.oauth.status'.
type CallPath<Api, Prefix extends string = ''> = {
  [Key in keyof Api & string]: Api[Key] extends (...args: never[]) => unknown ? `${Prefix}${Key}` : CallPath<Api[Key], `${Prefix}${Key}.`>;
}[keyof Api & string];
type ApiCall = CallPath<OpencodeServerApi>;

interface Scenario {
  // Makes the calls in the states that devaim meets, and gives back what they saw.
  run(api: OpencodeServerApi, project: string): Promise<unknown>;
  saw: unknown;
}

// Each call that devaim makes, in the states of the fake OpenCode that devaim meets. A new call of OpencodeServerApi
// needs its own entry, or the typecheck fails.
const SCENARIOS: Record<ApiCall, Scenario> = {
  'plugin.list': {
    run: async (api) => {
      const early = await api.plugin.list();
      await waitForPlugins(api);
      const loaded = await api.plugin.list();
      return { early: early.data.length, loaded: loaded.data.length };
    },
    saw: { early: 0, loaded: 1 },
  },
  'model.list': {
    run: async (api) => {
      const early = await api.model.list();
      await wait(ALL_MODELS_DELAY_MS);
      const { data: models } = await api.model.list();
      return { early: early.data.length, providers: [...new Set(models.map((model) => model.providerID))].sort() };
    },
    saw: { early: 0, providers: ['anthropic', 'claude-agent', 'ollama', 'openai', 'opencode'] },
  },
  'model.default': {
    run: async (api) => {
      await wait(ALL_MODELS_DELAY_MS);
      return (await api.model.default()).data?.providerID;
    },
    saw: 'anthropic',
  },
  'config.get': {
    run: async (api, project) => {
      const servers = parseMcpServers(await api.config.get({ location: { directory: project } }));
      const outsideProject = await api.config.get({ location: { directory: createTemporaryDirectory() } });
      const missing = await readFailure(api.config.get({ location: { directory: path.join(project, 'missing') } }));
      return { servers, outsideProject: Object.keys(parseMcpServers(outsideProject)).sort(), missing };
    },
    saw: {
      servers: { docs: DOCS, linear: LINEAR, sentry: { type: 'remote', url: SENTRY_URL, disabled: true } },
      outsideProject: ['linear', 'sentry'],
      missing: 'LocationNotFoundError',
    },
  },
  'debug.location.evict': {
    run: async (api, project) => {
      const location = { directory: project };
      const listServers = async () => Object.keys(parseMcpServers(await api.config.get({ location }))).sort();
      const readProjectId = async () => (await api.location.get({ location })).project.id;
      const [before, oldId] = [await listServers(), await readProjectId()];
      fs.rmSync(path.join(project, 'opencode.json'));
      runGit(project, 'init', '-q');
      runGit(project, 'remote', 'add', 'origin', 'https://github.com/acme/demo.git');
      const [kept, keptId] = [await listServers(), await readProjectId()];
      await api.debug.location.evict({ location });
      return { before, kept, after: await listServers(), isIdKept: keptId === oldId, isIdNewAfter: (await readProjectId()) !== oldId };
    },
    saw: {
      before: ['docs', 'linear', 'sentry'],
      kept: ['docs', 'linear', 'sentry'],
      after: ['linear', 'sentry'],
      isIdKept: true,
      isIdNewAfter: true,
    },
  },
  'location.get': {
    run: async (api, project) => {
      const found = await api.location.get({ location: { directory: project } });
      const missing = await readFailure(api.location.get({ location: { directory: path.join(project, 'missing') } }));
      return { isProject: found.directory === project, missing };
    },
    saw: { isProject: true, missing: 'LocationNotFoundError' },
  },
  'session.list': {
    run: async (api, project) => {
      const location = { directory: project };
      const { project: ofProject } = await api.location.get({ location });
      const { id, projectID } = await api.session.create({ location });
      await api.session.create({ location: { directory: createTemporaryDirectory() } });
      const { data: sessions } = await api.session.list({ project: ofProject.id, parentID: null, order: 'desc', limit: 20 });
      return { isInProject: projectID === ofProject.id, isListed: sessions.map((session) => session.id).join() === id };
    },
    saw: { isInProject: true, isListed: true },
  },
  'session.create': {
    run: async (api, project) => {
      const { location } = await api.session.create({ location: { directory: project } });
      return { isInProject: location.directory === project };
    },
    saw: { isInProject: true },
  },
  'session.get': {
    run: async (api) => {
      const { id } = await api.session.create();
      const found = await api.session.get({ sessionID: id });
      return { found: found.id === id, missing: await readFailure(api.session.get({ sessionID: MISSING_SESSION })) };
    },
    saw: { found: true, missing: 'SessionNotFoundError' },
  },
  'session.switchModel': {
    run: async (api) => {
      const { id } = await api.session.create();
      await api.session.switchModel({ sessionID: id, model: CLAUDE_OPUS });
      const chosen = (await api.session.get({ sessionID: id })).model;
      await api.session.switchModel({ sessionID: id, model: GPT_5 });
      const withoutVariant = (await api.session.get({ sessionID: id })).model;
      const missing = await readFailure(api.session.switchModel({ sessionID: MISSING_SESSION, model: GPT_5 }));
      return { chosen, withoutVariant, missing };
    },
    saw: { chosen: CLAUDE_OPUS, withoutVariant: { ...GPT_5, variant: 'default' }, missing: 'SessionNotFoundError' },
  },
  'session.switchAgent': {
    run: async (api) => {
      const { id, agent } = await api.session.create();
      await api.session.switchAgent({ sessionID: id, agent: 'plan' });
      const chosen = (await api.session.get({ sessionID: id })).agent;
      return { atFirst: agent, chosen, missing: await readFailure(api.session.switchAgent({ sessionID: MISSING_SESSION, agent: 'plan' })) };
    },
    saw: { atFirst: undefined, chosen: 'plan', missing: 'SessionNotFoundError' },
  },
  'session.move': {
    run: async (api) => {
      const { id } = await api.session.create();
      const directory = createTemporaryDirectory();
      await api.session.move({ sessionID: id, directory });
      const moved = await api.session.get({ sessionID: id });
      const missing = await readFailure(api.session.move({ sessionID: MISSING_SESSION, directory }));
      return { isMoved: moved.location.directory === directory, missing };
    },
    saw: { isMoved: true, missing: 'SessionNotFoundError' },
  },
  'session.remove': {
    run: async (api) => {
      const { id } = await api.session.create();
      await api.session.remove({ sessionID: id });
      return {
        removed: await readFailure(api.session.get({ sessionID: id })),
        again: await readFailure(api.session.remove({ sessionID: id })),
      };
    },
    saw: { removed: 'SessionNotFoundError', again: 'SessionNotFoundError' },
  },
  'session.prompt': {
    run: async (api) => {
      const { id } = await api.session.create();
      const { type, payload, delivery } = await api.session.prompt({ sessionID: id, text: 'Say hello.' });
      const missing = await readFailure(api.session.prompt({ sessionID: MISSING_SESSION, text: 'Say hello.' }));
      return { type, text: 'text' in payload && payload.text, delivery, missing };
    },
    saw: { type: 'user', text: 'Say hello.', delivery: 'steer', missing: 'SessionNotFoundError' },
  },
  'session.command': {
    run: async (api) => {
      const { id } = await api.session.create();
      await api.session.command({ sessionID: id, name: 'review', text: 'the tests' });
      return {
        unknown: await readFailure(api.session.command({ sessionID: id, name: 'nope', text: '' })),
        missing: await readFailure(api.session.command({ sessionID: MISSING_SESSION, name: 'review', text: '' })),
      };
    },
    saw: { unknown: 'CommandNotFoundError', missing: 'SessionNotFoundError' },
  },
  'agent.list': {
    run: async (api) => (await api.agent.list()).data.map(({ id, mode, hidden }) => `${id} ${mode}${hidden ? ' hidden' : ''}`),
    saw: ['build primary', 'general subagent', 'title primary hidden', 'plan primary'],
  },
  'command.list': {
    run: async (api) => (await api.command.list()).data.map(({ name }) => name),
    saw: ['init', 'review'],
  },
  'skill.list': {
    run: async (api, project) => {
      writeFile(project, '.opencode/skills/count/SKILL.md', '---\nname: count\ndescription: Counts\n---\nCount.\n');
      const { data } = await api.skill.list({ location: { directory: project } });
      return data.map(({ id, description }) => ({ id, description }));
    },
    saw: [{ id: 'count', description: 'Counts' }],
  },
  'file.find': {
    run: async (api, project) => {
      writeFile(project, 'src/count.ts', '');
      const search = (query: string) => api.file.find({ location: { directory: project }, query, limit: 2 });
      return [await search('src'), await search('')].map(({ data }) => data.map((entry) => `${entry.type} ${entry.path}`));
    },
    saw: [
      ['directory src/', 'file src/count.ts'],
      ['directory /', 'directory src/'],
    ],
  },
  'session.inbox.list': {
    run: async (api) => {
      const { id } = await api.session.create();
      await runPrompts(api, id, ['Say hello.', 'Wait for me.'], 'session.step.started');
      const waiting = await api.session.inbox.list({ sessionID: id });
      const missing = await readFailure(api.session.inbox.list({ sessionID: MISSING_SESSION }));
      return { waiting: waiting.map((item) => item.type === 'user' && item.payload.text), missing };
    },
    saw: { waiting: ['Wait for me.'], missing: 'SessionNotFoundError' },
  },
  'session.inbox.cancel': {
    run: async (api) => {
      const { id } = await api.session.create();
      await runPrompts(api, id, ['Say hello.', 'Wait for me.'], 'session.step.started');
      const [waiting] = await api.session.inbox.list({ sessionID: id });
      await api.session.inbox.cancel({ sessionID: id, inboxID: waiting?.id ?? '' });
      return {
        waiting: (await api.session.inbox.list({ sessionID: id })).length,
        again: await readFailure(api.session.inbox.cancel({ sessionID: id, inboxID: waiting?.id ?? '' })),
        missing: await readFailure(api.session.inbox.cancel({ sessionID: MISSING_SESSION, inboxID: 'msg_1' })),
      };
    },
    saw: { waiting: 0, again: null, missing: 'SessionNotFoundError' },
  },
  'session.interrupt': {
    run: async (api) => {
      const { id } = await api.session.create();
      const types = await runPrompts(api, id, ['Take your time.', 'Wait for me.'], 'session.text.delta');
      const stopped = await api.session.interrupt({ sessionID: id });
      const again = await api.session.interrupt({ sessionID: id });
      const waiting = (await api.session.inbox.list({ sessionID: id })).length;
      await api.session.interrupt({ sessionID: id, resume: true });
      const missing = await readFailure(api.session.interrupt({ sessionID: MISSING_SESSION }));
      return { hasStarted: types.includes('session.step.started'), stopped, again, waiting, missing };
    },
    saw: { hasStarted: true, stopped: { interrupted: true }, again: { interrupted: false }, waiting: 1, missing: 'SessionNotFoundError' },
  },
  'session.form.reply': {
    run: async (api) => {
      const { sessionID, id: formID } = await askUser(api, 'Ask a question.', 'form.created');
      const reply = { sessionID, formID, answer: { q0: 'Sent' } };
      return { answered: await readFailure(api.session.form.reply(reply)), again: await readFailure(api.session.form.reply(reply)) };
    },
    saw: { answered: null, again: 'FormNotFoundError' },
  },
  'session.form.cancel': {
    run: async (api) => {
      const { sessionID, id: formID } = await askUser(api, 'Ask a question.', 'form.created');
      return {
        cancelled: await readFailure(api.session.form.cancel({ sessionID, formID })),
        again: await readFailure(api.session.form.cancel({ sessionID, formID })),
      };
    },
    saw: { cancelled: null, again: 'FormNotFoundError' },
  },
  'permission.reply': {
    run: async (api) => {
      const { sessionID, id: requestID } = await askUser(api, 'Ask for a permission.', 'permission.asked');
      const reply = { sessionID, requestID, decision: 'reject', message: 'Use another command.' } as const;
      return { answered: await readFailure(api.permission.reply(reply)), again: await readFailure(api.permission.reply(reply)) };
    },
    saw: { answered: null, again: 'PermissionNotFoundError' },
  },
  'session.message.get': {
    run: async (api) => {
      const { id } = await api.session.create();
      await runPrompts(api, id, ['Say hello.'], 'session.execution.succeeded');
      const { data: messages } = await api.message.list({ sessionID: id, order: 'asc', limit: 2 });
      const found = await Promise.all(messages.map((message) => api.session.message.get({ sessionID: id, messageID: message.id })));
      return {
        areSame: isDeepStrictEqual(found, messages),
        missing: await readFailure(api.session.message.get({ sessionID: id, messageID: 'msg_missing' })),
        missingSession: await readFailure(api.session.message.get({ sessionID: MISSING_SESSION, messageID: 'msg_missing' })),
      };
    },
    saw: { areSame: true, missing: 'MessageNotFoundError', missingSession: 'SessionNotFoundError' },
  },
  'message.list': {
    run: async (api) => {
      const { id } = await api.session.create();
      await runPrompts(api, id, ['Say hello.'], 'session.execution.succeeded');
      const first = await api.message.list({ sessionID: id, order: 'asc', limit: 2 });
      const second = await api.message.list({ sessionID: id, limit: 2, cursor: first.cursor.next ?? '' });
      const afterLast = await api.message.list({ sessionID: id, limit: 2, cursor: second.cursor.next ?? '' });
      const latest = await api.message.list({ sessionID: id, order: 'desc', limit: 1 });
      return {
        pages: [first, second, afterLast, latest].map(({ data }) => data.map(({ type }) => type)),
        missing: await readFailure(api.message.list({ sessionID: MISSING_SESSION })),
      };
    },
    saw: { pages: [['user', 'assistant'], ['idle'], [], ['idle']], missing: 'SessionNotFoundError' },
  },
  'event.subscribe': {
    run: async (api) => {
      const { id } = await api.session.create();
      return runPrompts(api, id, ['Say hello.'], 'session.execution.succeeded');
    },
    saw: [
      'server.connected',
      'session.inbox.enqueued',
      'session.execution.started',
      'session.inbox.delivered',
      'session.step.started',
      'session.text.started',
      'session.text.delta',
      'session.text.delta',
      'session.text.ended',
      'session.step.ended',
      'session.execution.succeeded',
    ],
  },
  'credential.remove': {
    run: async (api) => {
      await waitForPlugins(api);
      await api.credential.remove({ credentialID: 'cred_chatgpt' });
      return {
        openai: await listConnections(api, 'openai'),
        again: await readFailure(api.credential.remove({ credentialID: 'cred_chatgpt' })),
      };
    },
    saw: { openai: [], again: null },
  },
  'integration.list': {
    run: async (api) => {
      const early = await api.integration.list();
      await waitForPlugins(api);
      const { data: integrations } = await api.integration.list();
      return {
        early: early.data.length,
        signedIn: integrations.flatMap(({ id, connections }) => (connections.length > 0 ? [id] : [])).sort(),
        signedOut: integrations.flatMap(({ id, connections }) => (connections.length > 0 ? [] : [id])).sort(),
      };
    },
    saw: { early: 0, signedIn: ['claude-agent', 'google', 'mcp_1647c9ab3d8d3ad3', 'openai'], signedOut: ['github-copilot'] },
  },
  'integration.get': {
    run: async (api) => {
      await waitForPlugins(api);
      const connections: Record<string, string[]> = {};
      for (const integrationID of ['openai', 'github-copilot', 'google', 'mistral', 'claude-agent']) {
        connections[integrationID] = await listConnections(api, integrationID);
      }
      return connections;
    },
    saw: { openai: ['oauth'], 'github-copilot': [], google: ['env'], mistral: [], 'claude-agent': ['external'] },
  },
  'integration.connect.key': {
    run: async (api) => {
      await waitForPlugins(api);
      await api.integration.connect.key({ integrationID: 'mistral', key: 'sk-test' });
      await api.integration.connect.key({ integrationID: 'azure', key: 'sk-test', answer: { resourceName: 'acme' } });
      return { mistral: await listConnections(api, 'mistral'), azure: await listConnections(api, 'azure') };
    },
    saw: { mistral: ['key'], azure: ['key'] },
  },
  'integration.connect.external': {
    run: async (api) => {
      await waitForPlugins(api);
      await api.integration.connect.external({ integrationID: 'claude-agent', methodID: 'claude-login' });
      const { data } = await api.integration.get({ integrationID: 'claude-agent' });
      return {
        methods: await listConnections(api, 'claude-agent'),
        statuses: data.connections.map((connection) => connection.status?.status ?? 'connected'),
      };
    },
    saw: { methods: ['external', 'external'], statuses: ['needs_auth', 'needs_auth'] },
  },
  'integration.oauth.connect': {
    run: async (api) => {
      await waitForPlugins(api);
      const chatgpt = await api.integration.oauth.connect({ integrationID: 'openai', methodID: 'chatgpt-token-sharing' });
      const answer = { deploymentType: 'enterprise', enterpriseUrl: 'https://acme.ghe.com' };
      const copilot = await api.integration.oauth.connect({ integrationID: 'github-copilot', methodID: 'device', answer });
      return {
        chatgpt: { mode: chatgpt.data.mode, paste: chatgpt.data.paste },
        copilot: { url: copilot.data.url, instructions: copilot.data.instructions },
      };
    },
    saw: {
      chatgpt: { mode: 'auto', paste: true },
      copilot: { url: 'https://acme.ghe.com/login/device', instructions: 'Enter code: DEMO-1234' },
    },
  },
  'integration.oauth.status': {
    run: async (api) => {
      await waitForPlugins(api);
      const { data: attempt } = await api.integration.oauth.connect({ integrationID: 'openai', methodID: 'chatgpt-token-sharing' });
      const pending = await api.integration.oauth.status({ integrationID: 'openai', attemptID: attempt.attemptID });
      await api.integration.oauth.complete({ integrationID: 'openai', attemptID: attempt.attemptID, code: 'code-1' });
      const complete = await api.integration.oauth.status({ integrationID: 'openai', attemptID: attempt.attemptID });
      return {
        statuses: [pending.data.status, complete.data.status],
        connections: await listConnections(api, 'openai'),
        missing: await readFailure(api.integration.oauth.status({ integrationID: 'openai', attemptID: MISSING_ATTEMPT })),
        ofAnotherProvider: await readFailure(
          api.integration.oauth.status({ integrationID: 'github-copilot', attemptID: attempt.attemptID }),
        ),
      };
    },
    saw: {
      statuses: ['pending', 'complete'],
      connections: ['oauth', 'oauth'],
      missing: 'IntegrationAttemptNotFoundError',
      ofAnotherProvider: 'IntegrationAttemptNotFoundError',
    },
  },
  'integration.oauth.complete': {
    run: async (api) => {
      await waitForPlugins(api);
      const { data: attempt } = await api.integration.oauth.connect({ integrationID: 'openai', methodID: 'chatgpt-token-sharing' });
      return {
        known: await readFailure(api.integration.oauth.complete({ integrationID: 'openai', attemptID: attempt.attemptID, code: 'code-1' })),
        missing: await readFailure(api.integration.oauth.complete({ integrationID: 'openai', attemptID: MISSING_ATTEMPT, code: 'code-1' })),
      };
    },
    saw: { known: null, missing: 'IntegrationAttemptNotFoundError' },
  },
  'integration.oauth.cancel': {
    run: async (api) => {
      await waitForPlugins(api);
      const { data } = await api.integration.oauth.connect({ integrationID: 'github-copilot', methodID: 'device' });
      const attempt = { integrationID: 'github-copilot', attemptID: data.attemptID };
      return {
        known: await readFailure(api.integration.oauth.cancel(attempt)),
        statusAfterCancel: await readFailure(api.integration.oauth.status(attempt)),
        missing: await readFailure(api.integration.oauth.cancel({ ...attempt, attemptID: MISSING_ATTEMPT })),
      };
    },
    saw: { known: null, statusAfterCancel: 'IntegrationAttemptNotFoundError', missing: null },
  },
};

const MISSING_SESSION_ANSWER = JSON.stringify({ _tag: 'SessionNotFoundError', sessionID: 'abc', message: 'Session not found: abc' });

let checkExchange: (exchange: OpencodeExchange) => string[];

before(async () => {
  checkExchange = createOpencodeSpecChecker(await readOpencodeApiSpec(BUNDLED_OPENCODE));
});

describe('the fake OpenCode', () => {
  itParam(
    'answers ${value} as the API spec of the bundled OpenCode says',
    Object.keys(SCENARIOS) as ApiCall[],
    async (call) => {
      const { run, saw } = SCENARIOS[call];
      const fake = await startFakeOpencode();

      const seen = await run(fake.api, fake.project).catch((error: unknown) => `failed: ${String(error)}`);
      await fake.stop();

      assert.deepEqual(
        { called: fake.calls.has(call), seen, problems: fake.exchanges.flatMap(listProblems) },
        { called: true, seen: saw, problems: [] },
      );
    },
    { timeout: 20_000 },
  );

  it('answers the sign-ins of a provider before its plugins load as OpenCode 2.5.1 answers an unknown provider', async () => {
    const fake = await startFakeOpencode({ DEVAIM_FAKE_OPENCODE_PLUGINS_DELAY_MS: '60000' });
    const { integration } = fake.api;
    const attempt = { integrationID: 'openai', attemptID: 'con_1' };
    await wait(USUAL_PLUGINS_DELAY_MS);

    for (const call of [
      () => integration.get({ integrationID: 'openai' }),
      () => integration.get({ integrationID: 'claude-agent' }),
      () => integration.connect.key({ integrationID: 'openai', key: 'sk-test' }),
      () => integration.connect.external({ integrationID: 'claude-agent', methodID: 'claude-login' }),
      () => integration.oauth.connect({ integrationID: 'openai', methodID: 'chatgpt-token-sharing' }),
      () => integration.oauth.status(attempt),
      () => integration.oauth.complete({ ...attempt, code: 'code-1' }),
      () => integration.oauth.cancel(attempt),
    ]) {
      await call().catch(() => undefined);
    }
    await fake.stop();

    // OpenCode 2.5.1 itself answers 500 when it cannot start a sign-in, which its spec does not declare.
    assert.deepEqual(
      { statuses: fake.exchanges.map(({ status }) => status), problems: fake.exchanges.flatMap(listProblems) },
      {
        statuses: [404, 404, 404, 404, 500, 404, 404, 204],
        problems: ['POST /api/integration/openai/connect/oauth: status 500 is not in the spec, which has 200, 400, 401, 404'],
      },
    );
  });
});

describe('recordOpencodeExchanges', () => {
  it('records a call that nobody awaited and that got no answer, as a problem that names its error', async () => {
    const { fetch, exchanges, settle } = recordOpencodeExchanges();
    const client = OpenCode.make({ baseUrl: CLOSED_ADDRESS, fetch });

    void client.plugin.list().catch(() => undefined);
    await settle();

    assert.deepEqual(exchanges.flatMap(listProblems), ['GET /api/plugin: no answer: TypeError: fetch failed']);
  });

  it('waits for the answer of a call that nobody awaited, so that it is checked too', async (t) => {
    const server = await startLateServer({ location: { directory: '/home/demo/acme' }, data: [] });
    t.after(() => server.close());
    const { fetch, exchanges, settle } = recordOpencodeExchanges();
    const client = OpenCode.make({ baseUrl: server.url, fetch });

    void client.plugin.list();
    await settle();

    assert.deepEqual(
      exchanges.map(({ status }) => status),
      [200],
    );
  });
});

describe('startOpencodeServer', () => {
  it('names the binary that it could not start', async () => {
    const binaryPath = path.join(createTemporaryDirectory(), 'opencode');

    const act = () => startOpencodeServer(binaryPath);

    await assert.rejects(act, { message: `OpenCode did not start from ${binaryPath}: spawn ${binaryPath} ENOENT` });
  });
});

describe('createOpencodeSpecChecker', () => {
  itParam(
    'finds ${value.title}',
    [
      { title: 'nothing in an exchange that follows the spec', exchange: generateOpencodeExchange(), problems: [] },
      {
        title: 'nothing in the folder of a request',
        exchange: generateOpencodeExchange({
          url: 'http://127.0.0.1:4096/api/config?location%5Bdirectory%5D=%2Fhome%2Fdemo',
          responseBody: '[]',
        }),
        problems: [],
      },
      {
        title: 'a field that the spec requires and the answer lacks',
        exchange: generateOpencodeExchange({
          url: 'http://127.0.0.1:4096/api/model',
          responseBody: JSON.stringify({ location: { directory: '/home/demo/acme' }, data: [generateOpencodeModel({ limit: undefined })] }),
        }),
        problems: ["answer 200/data/0 must have required property 'limit'"],
      },
      {
        title: 'a field of the answer that the spec does not have',
        exchange: generateOpencodeExchange({
          method: 'POST',
          url: 'http://127.0.0.1:4096/api/session',
          requestBody: '{}',
          responseBody: JSON.stringify({ data: { ...generateOpencodeSession(), directory: '/home/demo/acme' } }),
        }),
        problems: ['answer 200/data must NOT have additional properties (directory)'],
      },
      {
        title: 'a request body that the spec refuses',
        exchange: generateOpencodeExchange({
          method: 'POST',
          url: 'http://127.0.0.1:4096/api/session/ses_1/move',
          requestBody: JSON.stringify({ folder: '/home/demo' }),
          status: 204,
          contentType: null,
          responseBody: '',
        }),
        problems: ["request body must have required property 'directory'", 'request body must NOT have additional properties (folder)'],
      },
      {
        title: 'a request body where the spec has none',
        exchange: generateOpencodeExchange({ requestBody: '{}' }),
        problems: ['request body is not in the spec'],
      },
      {
        title: 'a request without the body that the spec requires',
        exchange: generateOpencodeExchange({
          method: 'POST',
          url: 'http://127.0.0.1:4096/api/session/ses_1/move',
          status: 204,
          contentType: null,
          responseBody: '',
        }),
        problems: ['request body is missing'],
      },
      {
        title: 'a status that the spec does not declare',
        exchange: generateOpencodeExchange({ status: 500, responseBody: JSON.stringify({ _tag: 'UnknownError', message: 'Failed' }) }),
        problems: ['status 500 is not in the spec, which has 200, 400, 401, 404'],
      },
      {
        title: 'an error without the JSON body that the spec declares',
        exchange: generateOpencodeExchange({
          url: 'http://127.0.0.1:4096/api/integration/openai',
          status: 404,
          contentType: null,
          responseBody: '',
        }),
        problems: ['answer 404 is without a content type, not JSON'],
      },
      {
        title: 'a body on a status that has none',
        exchange: generateOpencodeExchange({
          method: 'POST',
          url: 'http://127.0.0.1:4096/api/session/ses_1/model',
          requestBody: JSON.stringify({ model: { providerID: 'openai', id: 'gpt-5' } }),
          status: 204,
          responseBody: '{}',
        }),
        problems: ['answer 204 has a body, the spec has none'],
      },
      {
        title: 'a path parameter that the spec refuses',
        exchange: generateOpencodeExchange({
          url: 'http://127.0.0.1:4096/api/session/abc',
          status: 404,
          responseBody: MISSING_SESSION_ANSWER,
        }),
        problems: ['path sessionID must match pattern "^ses"'],
      },
      {
        title: 'a query parameter that the spec does not have',
        exchange: generateOpencodeExchange({ url: 'http://127.0.0.1:4096/api/plugin?folder=%2Fhome%2Fdemo' }),
        problems: ['query folder is not in the spec'],
      },
      {
        title: 'nothing in a route whose fixed segment could be a parameter',
        exchange: generateOpencodeExchange({ url: 'http://127.0.0.1:4096/api/session/active', responseBody: JSON.stringify({ data: {} }) }),
        problems: [],
      },
      {
        title: 'an event that lacks a field, among events that follow the spec',
        exchange: generateOpencodeExchange({
          url: 'http://127.0.0.1:4096/api/event',
          contentType: 'text/event-stream',
          responseBody: [
            'data: {"id":"evt_1","type":"server.connected","data":{"stream":"stream-1"}}',
            ': heartbeat',
            'data: {"id":"evt_2","created":1798370761870,"type":"session.text.delta","data":{"sessionID":"ses_1","ordinal":0,"delta":"Do"}}',
            'data: {"id":"evt_3","created":1798370761870,"type":"session.text.written","data":{}}',
            '',
          ].join('\n\n'),
        }),
        problems: [
          "event session.text.delta/data must have required property 'assistantMessageID'",
          'event session.text.written is not in the spec',
        ],
      },
      {
        title: 'a route that the spec does not have',
        exchange: generateOpencodeExchange({ url: 'http://127.0.0.1:4096/api/plugins' }),
        problems: ['GET /api/plugins is not in the spec'],
      },
    ],
    ({ exchange, problems }) => {
      const found = checkExchange(exchange);

      assert.deepEqual(found, problems);
    },
  );
});

function writeFile(directory: string, filePath: string, content: string): void {
  const file = path.join(directory, filePath);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

async function startFakeOpencode(env: Record<string, string> = {}): Promise<{
  api: OpencodeServerApi;
  project: string;
  calls: Set<string>;
  exchanges: OpencodeExchange[];
  stop(): Promise<void>;
}> {
  const configHome = createTemporaryDirectory();
  const project = createTemporaryDirectory();
  const accountsPath = path.join(createTemporaryDirectory(), 'opencode-accounts.json');
  const sentry = { type: 'remote', url: SENTRY_URL, enabled: false };
  fs.mkdirSync(path.join(configHome, 'opencode'));
  fs.writeFileSync(path.join(configHome, 'opencode', 'opencode.json'), JSON.stringify({ mcp: { sentry, servers: { linear: LINEAR } } }));
  fs.writeFileSync(path.join(project, 'opencode.json'), JSON.stringify({ mcp: { servers: { docs: DOCS } } }));
  fs.writeFileSync(
    accountsPath,
    JSON.stringify([
      { id: 'openai', name: 'OpenAI', connections: [{ type: 'credential', id: 'cred_chatgpt', label: 'ChatGPT', method: 'oauth' }] },
      { id: 'google', name: 'Google', connections: [{ type: 'env', name: 'GEMINI_API_KEY' }] },
      {
        id: 'claude-agent',
        name: 'Claude Agent',
        connections: [{ type: 'credential', id: 'cred_claude', label: 'Claude Agent', method: 'external' }],
      },
      {
        id: 'mcp_1647c9ab3d8d3ad3',
        name: 'datadog-eu',
        connections: [{ type: 'credential', id: 'cred_datadog', label: 'datadog-eu', method: 'oauth' }],
      },
    ]),
  );
  const server = await startOpencodeServer(FAKE_OPENCODE, {
    env: {
      XDG_CONFIG_HOME: configHome,
      DEVAIM_FAKE_OPENCODE_ACCOUNTS: accountsPath,
      DEVAIM_FAKE_OPENCODE_FREE_MODELS: '1',
      DEVAIM_FAKE_CLAUDE_PROBE_DELAY_MS: '0',
      DEVAIM_FAKE_OAUTH_COMPLETE_DELAY_MS: 'never',
      OPENCODE_CLAUDE_PATH: createFakeClaudeCode(createTemporaryDirectory(), { isSignedIn: false }),
      OPENCODE_CONFIG_CONTENT: JSON.stringify({ providers: { ollama: { models: { 'llama3.2': { name: 'Llama 3.2' } } } } }),
      ...env,
    },
  });
  const { fetch, exchanges, settle } = recordOpencodeExchanges();
  const calls = new Set<string>();
  const client = OpenCode.make({ baseUrl: server.url, headers: { authorization: server.authorization }, fetch });
  const stop = async () => {
    await settle();
    server.stop();
  };
  return { api: recordCalls(client, calls), project, calls, exchanges, stop };
}

// Keeps the path of each call made through the client, such as 'integration.oauth.status'.
function recordCalls<Api extends object>(api: Api, calls: Set<string>, prefix = ''): Api {
  return new Proxy(api, {
    get(target, key, receiver) {
      const value: unknown = Reflect.get(target, key, receiver);
      if (typeof key !== 'string') return value;
      if (typeof value === 'function') {
        return (...args: unknown[]) => {
          calls.add(`${prefix}${key}`);
          return Reflect.apply(value, target, args) as unknown;
        };
      }
      return value !== null && typeof value === 'object' ? recordCalls(value, calls, `${prefix}${key}.`) : value;
    },
  });
}

// A server that answers each request with the same JSON, but only after a while.
async function startLateServer(answer: unknown): Promise<{ url: string; close(): void }> {
  const server = http.createServer((_request, response) => {
    setTimeout(() => response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(answer)), LATE_ANSWER_MS);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, close: () => server.close() };
}

// Sends the messages to the agent, and gives the types of the events until the one asked for.
async function runPrompts(api: OpencodeServerApi, sessionID: string, texts: string[], lastType: OpenCodeEvent['type']): Promise<string[]> {
  const stream = new AbortController();
  const types: string[] = [];
  for await (const { type } of api.event.subscribe({ signal: stream.signal })) {
    types.push(type);
    if (type === 'server.connected') for (const text of texts) await api.session.prompt({ sessionID, text });
    if (type === lastType) break;
  }
  stream.abort();
  return types;
}

// Has the agent ask the user, and gives what it asks with its session.
async function askUser(
  api: OpencodeServerApi,
  text: string,
  type: 'permission.asked' | 'form.created',
): Promise<{ id: string; sessionID: string }> {
  const { id: sessionID } = await api.session.create();
  const stream = new AbortController();
  try {
    for await (const event of api.event.subscribe({ signal: stream.signal })) {
      if (event.type === 'server.connected') await api.session.prompt({ sessionID, text });
      if (event.type !== type) continue;
      return { id: event.type === 'form.created' ? event.data.form.id : event.data.id, sessionID };
    }
  } finally {
    stream.abort();
  }
  throw new Error('The agent asked nothing.');
}

// The tag of the error that OpenCode answered, such as 'SessionNotFoundError', or null when the call worked.
async function readFailure(call: Promise<unknown>): Promise<string | null> {
  try {
    await call;
    return null;
  } catch (error) {
    return error instanceof Error && '_tag' in error ? String(error._tag) : String(error);
  }
}

// How each connection of a provider was made: its sign-in method, or 'env' for an environment variable.
async function listConnections(api: OpencodeServerApi, integrationID: string): Promise<string[]> {
  const { data } = await api.integration.get({ integrationID });
  return data.connections.map((connection) => (connection.type === 'credential' ? connection.method : connection.type));
}

function listProblems(exchange: OpencodeExchange): string[] {
  return checkExchange(exchange).map((problem) => `${exchange.method} ${new URL(exchange.url).pathname}: ${problem}`);
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
