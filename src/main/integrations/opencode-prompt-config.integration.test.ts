import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { type TestContext, after, it } from 'node:test';
import { buildModelListConfigContent } from '#main/agents/application/agent-config.ts';
import type { LocalModelGateway, OpencodeGateway } from '#main/agents/application/ports.ts';
import { writeOpencodeTool } from '#main/agents/infrastructure/opencode-plugin.ts';
import { PROMPT_OFFER_TOOL, PROMPT_READ_TOOL, type PromptToolCall } from '#main/quick-prompts/domain/prompt-tools.ts';
import { servePromptTools } from '#main/quick-prompts/infrastructure/prompt-broker.ts';
import { UserFacingError } from '#shared/errors.ts';
import { createTestSettings } from '#test-support/fakes.ts';
import { generateOllamaModel } from '#test-support/generators/ollama-model.ts';
import { BUNDLED_OPENCODE, buildHomeVariables } from '#test-support/opencode-api-spec.ts';
import { startStubModel } from '#test-support/stub-model.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createTestOpencode } from '#test-support/test-opencode.ts';
import { waitUntil } from '#test-support/wait-until.ts';
import { createOpencodeDatabaseGate } from './opencode-database-gate.ts';
import { buildIsolatedPromptEnvironment, buildReadOnlyPromptConfig } from './opencode-prompt-config.ts';
import { createOpencodeQuickPrompts } from './opencode-quick-prompts.ts';
import { fetchSettledModelList, startOpencodeServerSession } from './opencode-server.ts';

const promptPlugin = fs.readFileSync(new URL('../quick-prompts/infrastructure/prompt-plugin.ts', import.meta.url), 'utf8');

it('gives the model only the prompt tools and requires a permission before a read', { timeout: 35_000 }, async () => {
  const directory = createTemporaryDirectory();
  const home = createTemporaryDirectory();
  const inherited = { ...process.env, ...buildHomeVariables(home), OPENCODE_DB: path.join(home, 'sessions.sqlite') };
  const config = path.join(home, '.config', 'opencode');
  fs.mkdirSync(config, { recursive: true });
  fs.writeFileSync(path.join(config, 'opencode.json'), JSON.stringify({ instructions: [path.join(home, 'unsafe-instructions.md')] }));
  fs.writeFileSync(path.join(home, 'unsafe-instructions.md'), 'Do not load this instruction.');
  const credentials = path.join(home, '.config', 'gcloud', 'application_default_credentials.json');
  fs.mkdirSync(path.dirname(credentials), { recursive: true });
  fs.writeFileSync(credentials, '{}');
  delete (inherited as NodeJS.ProcessEnv).GOOGLE_APPLICATION_CREDENTIALS;
  delete (inherited as NodeJS.ProcessEnv).CLOUDSDK_CONFIG;
  const tool = writeOpencodeTool(path.join(directory, 'plugin'), { source: promptPlugin, instructions: 'Answer read-only questions.' });
  const prompt = 'List the source files.';
  const model = await startStubModel({ toolCalls: [{ text: prompt, tool: PROMPT_READ_TOOL, input: { operation: 'list', value: '' } }] });
  const calls: PromptToolCall[] = [];
  const broker = await servePromptTools(async (call) => {
    calls.push(call);
    return 'src/example.ts';
  });
  after(() => broker.close());
  const inheritedEnvironment = buildIsolatedPromptEnvironment({ directory, homedir: home, environment: model.environment, inherited });
  const configContent = buildReadOnlyPromptConfig(
    tool.pluginUrl,
    tool.instructionsPath,
    { providers: model.config.providers, policies: [] },
    model.config.model,
  );
  const id = 'ses_quick_prompt_fixture';
  const databaseGate = createOpencodeDatabaseGate();
  const helper = await startOpencodeServerSession({
    binaryPath: BUNDLED_OPENCODE,
    cwd: home,
    databaseGate,
    inheritedEnvironment: inherited,
    env: { ...model.environment, OPENCODE_CONFIG_CONTENT: JSON.stringify(model.config) },
  });
  try {
    await helper.api.session.create({ id, location: { directory }, title: 'Read-only fixture' });
  } finally {
    await helper.close();
  }
  const server = await startOpencodeServerSession({
    binaryPath: BUNDLED_OPENCODE,
    cwd: directory,
    databaseGate,
    inheritedEnvironment,
    env: { ...broker.environment, DEVAIM_PROMPT_SESSION: id, OPENCODE_CONFIG_CONTENT: configContent },
  });
  after(() => server.close());
  const session = await server.api.session.get({ sessionID: id });
  assert.equal(inheritedEnvironment.GOOGLE_APPLICATION_CREDENTIALS, credentials);
  const controller = new AbortController();
  after(() => controller.abort());
  const events = server.api.event.subscribe({ types: ['permission.asked'], signal: controller.signal });

  const messageID = 'msg_quick_prompt_fixture';
  const inbox = server.api.event.subscribe({ types: ['session.inbox.enqueued'], signal: controller.signal })[Symbol.asyncIterator]();
  await inbox.next();
  await server.api.session.prompt({ sessionID: session.id, text: prompt, id: messageID, delivery: 'queue' });
  const accepted = await inbox.next();
  assert.equal(accepted.value?.type, 'session.inbox.enqueued');
  if (accepted.value?.type === 'session.inbox.enqueued') assert.equal(accepted.value.data.inboxID, messageID);
  for await (const event of events) {
    if (event.type !== 'permission.asked') continue;
    assert.equal(event.data.action, PROMPT_READ_TOOL);
    assert.deepEqual(calls, []);
    await server.api.permission.reply({ sessionID: session.id, requestID: event.data.id, decision: 'once' });
    break;
  }
  await waitUntil('the allowed tool reached devaim', () => calls.length > 0);

  const request = model.launches.find(({ userText }) => userText === prompt);
  assert.deepEqual(request?.tools.toSorted(), [PROMPT_OFFER_TOOL, PROMPT_READ_TOOL]);
  assert.doesNotMatch(request?.instructions ?? '', /Do not load this instruction/);
  assert.deepEqual(calls, [{ kind: 'read', operation: 'list', value: '' }]);
});

it('lists and validates models from the isolated configuration', { timeout: 35_000 }, async (t) => {
  const directory = createTemporaryDirectory();
  const model = await startStubModel({ toolCalls: [] });
  const home = usePromptHome(t, model.environment);
  const config = path.join(home, '.config', 'opencode');
  fs.mkdirSync(config, { recursive: true });
  fs.writeFileSync(path.join(config, 'opencode.json'), JSON.stringify(model.config));
  const databaseGate = createOpencodeDatabaseGate();
  const project = await startOpencodeServerSession({ binaryPath: BUNDLED_OPENCODE, cwd: home, databaseGate, env: {} });
  t.after(() => project.close());
  const createSession = t.mock.fn(async () => 'unused');
  const runner = createPromptRunner({ home, directory, databaseGate, environment: model.environment, createSession });
  t.after(() => runner.close());

  const [projectModels, promptModels] = await Promise.all([fetchSettledModelList(project.api), runner.listModels()]);
  const launch = { sessionId: null, settings: { model: model.config.model, variant: null, isAutoMode: false }, runTool: async () => '' };

  assert.ok(projectModels.some(({ providerID, id }) => `${providerID}/${id}` === model.config.model));
  assert.equal(promptModels.areModelsListed, true);
  assert.ok(!promptModels.models.some(({ id }) => id === model.config.model));
  await assert.rejects(
    runner.start(launch, { onChange() {}, onMove() {}, onEnd() {} }),
    new UserFacingError('errors.agents.modelUnavailable', { model: model.config.model }),
  );
  assert.equal(createSession.mock.callCount(), 0);
});

it('answers a Quick prompt with a listed local Ollama model', { timeout: 35_000 }, async (t) => {
  const directory = createTemporaryDirectory();
  const model = await startStubModel({ toolCalls: [] });
  const runner = createPromptRunner({
    home: usePromptHome(t, model.environment),
    directory,
    databaseGate: createOpencodeDatabaseGate(),
    environment: model.environment,
    localModels: {
      baseUrl: model.baseUrl,
      isRunning: async () => true,
      listModels: async () => [generateOllamaModel({ name: 'qwen3:4b' })],
    },
  });
  t.after(() => runner.close());
  const settings = { model: 'ollama/qwen3:4b', variant: null, isAutoMode: false };
  const question = 'Can the local model answer?';
  const answers: string[] = [];
  let finished = false;

  const { agent } = await runner.start(
    { sessionId: null, settings, runTool: async () => '' },
    {
      onChange(change) {
        if (change.kind === 'text-ended') answers.push(change.text);
        if (change.kind === 'work-changed' && !change.isWorking) finished = true;
      },
      onMove() {},
      onEnd() {},
    },
  );
  t.after(() => agent.close());
  await agent.send({ text: question });
  await waitUntil('the local turn ended', () => finished);

  assert.ok(model.userTexts.includes(question));
  assert.deepEqual(answers, ['Done.']);
});

it('clears questions left in a saved inbox before launching a resumed Quick prompt', { timeout: 35_000 }, async (t) => {
  const directory = createTemporaryDirectory();
  const sessionDirectory = path.join(directory, 'sessions');
  const firstQuestion = 'Hold the first answer.';
  const held = Promise.withResolvers<void>();
  const model = await startStubModel({
    toolCalls: [],
    waitToAnswer: (question) => (question === firstQuestion ? held.promise : Promise.resolve()),
  });
  const home = usePromptHome(t, model.environment);
  const databaseGate = createOpencodeDatabaseGate();
  const dispatcher = await startOpencodeServerSession({
    binaryPath: BUNDLED_OPENCODE,
    cwd: directory,
    databaseGate,
    env: { OPENCODE_CONFIG_CONTENT: JSON.stringify(model.config) },
  });
  fs.mkdirSync(sessionDirectory);
  const { id: sessionID } = await dispatcher.api.session.create({ location: { directory: sessionDirectory } });
  const leftover = 'A question about the previous context.';
  try {
    await dispatcher.api.session.prompt({ sessionID, text: firstQuestion });
    await waitUntil('the first answer is held', () => model.userTexts.includes(firstQuestion));
    await dispatcher.api.session.prompt({ sessionID, text: leftover, delivery: 'queue' });
    assert.equal((await dispatcher.api.session.inbox.list({ sessionID })).length, 1);
  } finally {
    await dispatcher.close();
    held.resolve();
  }
  const runner = createPromptRunner({ home, directory, databaseGate, environment: model.environment });
  t.after(() => runner.close());

  const { agent } = await runner.start(
    { sessionId: sessionID, settings: { model: null, variant: null, isAutoMode: false }, runTool: async () => '' },
    { onChange() {}, onMove() {}, onEnd() {} },
  );
  t.after(() => agent.close());

  assert.deepEqual(agent.conversation.waitingMessages, []);
  assert.ok(agent.conversation.entries.some((entry) => entry.kind === 'user-message' && entry.text === firstQuestion));
  assert.ok(!model.userTexts.includes(leftover));
});

function usePromptHome(t: TestContext, environment: Record<string, string>): string {
  const home = createTemporaryDirectory();
  const inherited = { ...process.env, ...buildHomeVariables(home), ...environment, OPENCODE_DB: path.join(home, 'sessions.sqlite') };
  t.mock.property(process, 'env', inherited);
  return home;
}

function createPromptRunner({
  home,
  directory,
  databaseGate,
  environment,
  createSession,
  localModels = { baseUrl: '', isRunning: async () => false, listModels: async () => [] },
}: {
  home: string;
  directory: string;
  databaseGate: ReturnType<typeof createOpencodeDatabaseGate>;
  environment: Record<string, string>;
  createSession?: OpencodeGateway['createSession'];
  localModels?: Pick<LocalModelGateway, 'baseUrl' | 'isRunning' | 'listModels'>;
}) {
  const settings = createTestSettings(directory);
  const opencode = createTestOpencode({
    binaryPath: BUNDLED_OPENCODE,
    homedir: home,
    environment: () => environment,
    fetchInitialConfigContent: () => buildModelListConfigContent({ settings, localModels }),
  });
  return createOpencodeQuickPrompts({
    dependencies: {
      settings,
      localModels,
      claude: {},
      system: { homedir: home },
      opencode: { ...opencode, createSession: createSession ?? opencode.createSession },
    },
    root: directory,
    plugin: writeOpencodeTool(path.join(directory, 'plugin'), { source: promptPlugin, instructions: 'Answer read-only questions.' }),
    databaseGate,
    serve: servePromptTools,
  });
}
