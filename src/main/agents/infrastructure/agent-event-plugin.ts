import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEVAIM_DIR } from '../../projects/domain/devaim-files.ts';
import { AGENT_EVENT_FILE } from '../domain/agent-event.ts';

export function writeAgentEventPlugin(pluginPath: string): string {
  fs.mkdirSync(path.dirname(pluginPath), { recursive: true });
  fs.writeFileSync(pluginPath, buildAgentEventPluginSource());
  return pathToFileURL(pluginPath).href;
}

function buildAgentEventPluginSource(): string {
  return `import fs from 'node:fs/promises';
import path from 'node:path';

export const DevaimAgentEvents = async ({ directory }) => {
  const eventFile = path.join(directory, ${JSON.stringify(DEVAIM_DIR)}, ${JSON.stringify(AGENT_EVENT_FILE)});
  const errorMessages = new Map();
  const writeEvent = async (event) => {
    const temporaryFile = eventFile + '.' + process.pid + '.tmp';
    await fs.writeFile(temporaryFile, JSON.stringify({ ...event, at: new Date().toISOString() }));
    await fs.rename(temporaryFile, eventFile);
  };
  return {
    event: async ({ event }) => {
      const sessionId = event.properties?.sessionID ?? null;
      if (event.type === 'session.error') {
        const error = event.properties?.error;
        errorMessages.set(sessionId, String(error?.data?.message ?? error?.name ?? 'Unknown error'));
      }
      if (event.type === 'session.idle') {
        const message = errorMessages.get(sessionId) ?? errorMessages.get(null);
        errorMessages.delete(sessionId);
        errorMessages.delete(null);
        await writeEvent(message === undefined ? { type: 'idle', sessionId } : { type: 'error', sessionId, message }).catch(() => {});
      }
    },
  };
};
`;
}
