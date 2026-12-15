import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { parseAgentEvent } from '../domain/agent-event.ts';
import { writeAgentEventPlugin } from './agent-event-plugin.ts';

interface OpencodeEvent {
  type: string;
  data: Record<string, unknown>;
}

interface PluginDefinition {
  id: string;
  setup(context: unknown): () => void;
}

const SUCCEEDED = { type: 'session.execution.succeeded', data: { sessionID: 'ses_main' } };
const QUOTA_FAILURE = {
  type: 'session.execution.failed',
  data: { sessionID: 'ses_main', error: { type: 'provider.auth', message: 'Quota exceeded', status: 401 } },
};
const STEP_FAILURE = {
  type: 'session.step.failed',
  data: { sessionID: 'ses_main', error: { type: 'provider.auth', message: 'Retrying' } },
};

async function loadPlugin(): Promise<PluginDefinition> {
  const pluginDirectory = path.join(createTemporaryDirectory(), 'devaim-agent-events');
  writeAgentEventPlugin(pluginDirectory);
  const pluginModule = (await import(pathToFileURL(path.join(pluginDirectory, 'index.js')).href)) as { default: PluginDefinition };
  return pluginModule.default;
}

async function runPlugin(plugin: PluginDefinition, projectDirectory: string, events: OpencodeEvent[]): Promise<void> {
  let markDrained = () => {};
  const drained = new Promise<void>((resolve) => (markDrained = resolve));
  async function* subscribe({ types }: { types?: string[] }) {
    try {
      yield* events.filter((event) => !types || types.includes(event.type));
    } finally {
      markDrained();
    }
  }
  const cleanUp = plugin.setup({ location: { directory: projectDirectory }, event: { subscribe } });
  await drained;
  cleanUp();
}

describe('writeAgentEventPlugin', () => {
  it('writes a plugin that OpenCode 2 loads by its id', async () => {
    const plugin = await loadPlugin();

    assert.equal(plugin.id, 'devaim.agent-events');
  });

  itParam(
    'writes ${value.expected.type} when OpenCode sends ${value.label}',
    [
      { label: 'a finished run', events: [SUCCEEDED], expected: { type: 'idle', sessionId: 'ses_main', message: '' } },
      {
        label: 'a failed run',
        events: [STEP_FAILURE, QUOTA_FAILURE],
        expected: { type: 'error', sessionId: 'ses_main', message: 'Quota exceeded' },
      },
      {
        label: 'a finished run after a failed one',
        events: [QUOTA_FAILURE, SUCCEEDED],
        expected: { type: 'idle', sessionId: 'ses_main', message: '' },
      },
    ],
    async ({ events, expected }) => {
      const projectDirectory = createTemporaryDirectory();
      fs.mkdirSync(path.join(projectDirectory, '.devaim'));
      const plugin = await loadPlugin();

      await runPlugin(plugin, projectDirectory, events);

      const agentEvent = parseAgentEvent(fs.readFileSync(path.join(projectDirectory, '.devaim', 'agent-event.json'), 'utf8'));
      assert.deepEqual({ type: agentEvent?.type, sessionId: agentEvent?.sessionId, message: agentEvent?.message }, expected);
    },
  );

  it('writes moved with location.directory to agent-location.json without clobbering agent-event.json', async () => {
    const projectDirectory = createTemporaryDirectory();
    fs.mkdirSync(path.join(projectDirectory, '.devaim'));
    const plugin = await loadPlugin();

    await runPlugin(plugin, projectDirectory, [
      { type: 'session.moved', data: { sessionID: 'ses_main', location: { directory: '/wt/other' } } },
      SUCCEEDED,
    ]);

    const movedEvent = parseAgentEvent(fs.readFileSync(path.join(projectDirectory, '.devaim', 'agent-location.json'), 'utf8'));
    const idleEvent = parseAgentEvent(fs.readFileSync(path.join(projectDirectory, '.devaim', 'agent-event.json'), 'utf8'));
    assert.deepEqual(
      { type: movedEvent?.type, sessionId: movedEvent?.sessionId, directory: movedEvent?.directory },
      { type: 'moved', sessionId: 'ses_main', directory: '/wt/other' },
    );
    assert.equal(idleEvent?.type, 'idle');
  });
});
