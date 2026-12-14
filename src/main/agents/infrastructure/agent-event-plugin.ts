import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEVAIM_DIR } from '#main/projects/domain/devaim-files.ts';
import { AGENT_EVENT_FILE } from '../domain/agent-event.ts';

const PLUGIN_ENTRY_FILE = 'index.js';

export function writeAgentEventPlugin(pluginDirectory: string): string {
  fs.mkdirSync(pluginDirectory, { recursive: true });
  fs.writeFileSync(path.join(pluginDirectory, PLUGIN_ENTRY_FILE), buildAgentEventPluginSource());
  return pathToFileURL(pluginDirectory).href;
}

function buildAgentEventPluginSource(): string {
  return `import fs from 'node:fs/promises';
import path from 'node:path';

const SUCCEEDED = 'session.execution.succeeded';
const FAILED = 'session.execution.failed';

export default {
  id: 'devaim.agent-events',
  setup(ctx) {
    const eventFile = path.join(ctx.location.directory, ${JSON.stringify(DEVAIM_DIR)}, ${JSON.stringify(AGENT_EVENT_FILE)});
    const writeEvent = async (event) => {
      const temporaryFile = eventFile + '.' + process.pid + '.tmp';
      await fs.writeFile(temporaryFile, JSON.stringify({ ...event, at: new Date().toISOString() }));
      await fs.rename(temporaryFile, eventFile);
    };
    const subscription = new AbortController();
    const listen = async () => {
      for await (const event of ctx.event.subscribe({ types: [SUCCEEDED, FAILED], signal: subscription.signal })) {
        const sessionId = event.data?.sessionID ?? null;
        const error = event.data?.error;
        const agentEvent =
          event.type === FAILED
            ? { type: 'error', sessionId, message: String(error?.message || error?.type || 'Unknown error') }
            : { type: 'idle', sessionId };
        await writeEvent(agentEvent).catch(() => {});
      }
    };
    listen().catch(() => {});
    return () => subscription.abort();
  },
};
`;
}
