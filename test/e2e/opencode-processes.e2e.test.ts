import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createFakeOpencodeRecord } from '#test-support/fake-opencode-calls.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';
import { findSidebarProject, waitForAgent } from './support/project-steps.ts';
import { openSettingsSection, showSettingsSection } from './support/settings-steps.ts';
import { waitUntil } from './support/wait-until.ts';

const OLLAMA_DELAY_MS = 1_000;

describe('the OpenCode processes of devaim', () => {
  it('are one server when devaim opens, which Connectors and the history use too, and the one of the agent', async () => {
    const { devaim, countProcesses, countRequests } = await launchWithAgent();
    await waitForAgent(devaim.page);
    await waitUntil(() => readModelListTime(devaim) !== null);

    await openSettingsSection(devaim, 'Connectors');
    await waitUntil(() => countRequests('/api/config') > 1);
    await showSettingsSection(devaim, 'History');
    await devaim.page.getByText('Fix the invite').first().waitFor();

    assert.deepEqual(countProcesses(), { servers: 1, agents: 1 });
  });

  it('are one server when devaim opens on Settings → Model providers', async () => {
    const { devaim, countProcesses } = await launchWithAgent();
    await runUntilModelsAreListed(devaim, () => openSettingsSection(devaim, 'Model providers'));
    // The agent starts once the models are listed. Until devaim follows its events, its server counts as one of devaim.
    await waitUntil(() => countProcesses().agents === 1);
    const { servers: serversOfFirstRun } = countProcesses();

    await runUntilModelsAreListed(devaim, () => devaim.restart());

    assert.equal(countProcesses().servers - serversOfFirstRun, 1);
  });

  it('are one server when the agent has no model to check, and Ollama answers slowly', async () => {
    const { devaim, countProcesses } = await launchWithAgent({
      model: null,
      settings: { disabledProviderIds: ['anthropic'] },
      environment: { DEVAIM_OLLAMA_URL: await startSlowOllama() },
    });
    await waitForAgent(devaim.page);

    await waitUntil(() => readModelListTime(devaim) !== null);

    assert.deepEqual(countProcesses(), { servers: 1, agents: 1 });
  });

  it('are one more server when Settings → Model providers opens later, for what OpenCode reads only when it starts', async () => {
    const { devaim, countProcesses } = await launchWithAgent();
    await waitUntil(() => readModelListTime(devaim) !== null);
    await moveClockForward(devaim, 60_000);

    await runUntilModelsAreListed(devaim, () => openSettingsSection(devaim, 'Model providers'));

    assert.equal(countProcesses().servers, 2);
  });

  it('start with the agent before OpenCode has listed its models, once devaim has the list of the last run', async () => {
    const { devaim, countProcesses } = await launchWithAgent({ environment: { DEVAIM_FAKE_OPENCODE_PLUGINS_DELAY_MS: '4000' } });
    await waitUntil(() => readModelListTime(devaim) !== null);
    await waitForAgent(devaim.page);
    const listOfFirstRun = readModelListTime(devaim);

    await devaim.restart();
    await waitForAgent(devaim.page);

    assert.deepEqual(
      { agents: countProcesses().agents, isListedAgain: readModelListTime(devaim) !== listOfFirstRun },
      { agents: 2, isListedAgain: false },
    );
  });
});

// Opens a project whose agent has a session, and counts what devaim starts and asks.
async function launchWithAgent({
  model = 'openai/gpt-5' as string | null,
  settings = {} as Record<string, unknown>,
  environment = {} as Record<string, string>,
} = {}) {
  const directory = createTemporaryDirectory();
  const sessionsPath = path.join(createTemporaryDirectory(), 'sessions.json');
  const session = { id: 'ses_main', title: 'Fix the invite', time: { created: 1, updated: 1 }, location: { directory } };
  fs.writeFileSync(sessionsPath, JSON.stringify([session]));
  const project = generateProject({ model, worktreePath: directory, agentSessionId: session.id });
  const { recordPath, readCalls } = createFakeOpencodeRecord();
  const devaim = await launchDevaim({
    settings,
    userDataFiles: { 'projects.json': [project] },
    environment: { DEVAIM_FAKE_OPENCODE_SESSIONS: sessionsPath, DEVAIM_FAKE_OPENCODE_RECORD: recordPath, ...environment },
  });
  after(() => devaim.close());
  // The agent starts as the user opens its project. After a restart, devaim opens it by itself.
  await findSidebarProject(devaim, project.issue.title).click();
  return {
    devaim,
    // The servers that devaim starts for its own calls, and those that each run an agent: devaim follows the events of these.
    countProcesses: () => {
      const agents = readCalls().filter(([, requestedPath]) => requestedPath === '/api/event').length;
      return { servers: readCalls().filter(([command]) => command === 'serve').length - agents, agents };
    },
    countRequests: (apiPath: string) => readCalls().filter(([, requestedPath]) => requestedPath === apiPath).length,
  };
}

// An Ollama that is not ready: it says so after a while.
async function startSlowOllama(): Promise<string> {
  const server = http.createServer((_request, response) => setTimeout(() => response.writeHead(503).end(), OLLAMA_DELAY_MS));
  after(() => server.close());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

// The time when devaim saved the last list of models that OpenCode gave.
function readModelListTime({ rootPath }: DevaimSession): number | null {
  return fs.statSync(path.join(rootPath, 'user-data', 'model-catalog.json'), { throwIfNoEntry: false })?.mtimeMs ?? null;
}

async function runUntilModelsAreListed(devaim: DevaimSession, action: () => Promise<unknown>): Promise<void> {
  const previousTime = readModelListTime(devaim);
  await action();
  await waitUntil(() => readModelListTime(devaim) !== previousTime);
}

async function moveClockForward({ app }: DevaimSession, durationMs: number): Promise<void> {
  await app.evaluate((_, addedMs) => {
    const readClock = Date.now;
    Date.now = () => readClock() + addedMs;
  }, durationMs);
}
