import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { parseAgentEvent } from '../domain/agent-event.ts';
import { writeAgentEventPlugin } from './agent-event-plugin.ts';

const QUOTA_ERROR = {
  type: 'session.error',
  properties: { sessionID: 'ses_main', error: { name: 'APIError', data: { message: 'Quota exceeded' } } },
};
const IDLE = { type: 'session.idle', properties: { sessionID: 'ses_main' } };

async function loadPluginHooks(projectDirectory: string) {
  const pluginUrl = writeAgentEventPlugin(path.join(createTemporaryDirectory(), 'devaim-agent-events.js'));
  const { DevaimAgentEvents } = (await import(pluginUrl)) as {
    DevaimAgentEvents(context: { directory: string }): Promise<{ event(input: { event: unknown }): Promise<void> }>;
  };
  return DevaimAgentEvents({ directory: projectDirectory });
}

describe('writeAgentEventPlugin', () => {
  itParam(
    'writes ${value.expected.type} when OpenCode sends ${value.label}',
    [
      { label: 'an idle event', events: [IDLE], expected: { type: 'idle', sessionId: 'ses_main', message: '' } },
      {
        label: 'an error, then an idle event',
        events: [QUOTA_ERROR, IDLE],
        expected: { type: 'error', sessionId: 'ses_main', message: 'Quota exceeded' },
      },
      {
        label: 'an idle event after an earlier error',
        events: [QUOTA_ERROR, IDLE, IDLE],
        expected: { type: 'idle', sessionId: 'ses_main', message: '' },
      },
    ],
    async ({ events, expected }) => {
      const projectDirectory = createTemporaryDirectory();
      fs.mkdirSync(path.join(projectDirectory, '.devaim'));
      const hooks = await loadPluginHooks(projectDirectory);

      for (const event of events) await hooks.event({ event });

      const agentEvent = parseAgentEvent(fs.readFileSync(path.join(projectDirectory, '.devaim', 'agent-event.json'), 'utf8'));
      assert.deepEqual({ type: agentEvent?.type, sessionId: agentEvent?.sessionId, message: agentEvent?.message }, expected);
    },
  );
});
