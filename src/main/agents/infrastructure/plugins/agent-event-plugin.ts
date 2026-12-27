import fs from 'node:fs/promises';
import path from 'node:path';
import type { OpenCodeEvent } from '@opencode/client';
import type { DEVAIM_DIR } from '#main/projects/domain/devaim-files.ts';
import type { AGENT_EVENT_FILE, AGENT_LOCATION_FILE, AgentEvent } from '../../domain/agent-event.ts';

// A plugin of OpenCode that tells devaim when the agent of a project ends its turn, fails, is stopped or moves to another folder. It
// writes each event in the .devaim folder of the project, which devaim watches (domain/agent-event.ts).
// OpenCode runs a copy of this file, alone: it can only import Node modules, and types.

// Written again, as the file runs alone. Their types are those of the constants of devaim, so they cannot differ.
const FOLDER: typeof DEVAIM_DIR = '.devaim';
const EVENT_FILE: typeof AGENT_EVENT_FILE = 'agent-event.json';
const LOCATION_FILE: typeof AGENT_LOCATION_FILE = 'agent-location.json';

const FOLLOWED_TYPES = [
  'session.execution.succeeded',
  'session.execution.failed',
  'session.execution.interrupted',
  'session.moved',
] as const;

export type FollowedEvent = Extract<OpenCodeEvent, { type: (typeof FOLLOWED_TYPES)[number] }>;

interface AgentContext {
  location: { directory: string };
  event: { subscribe(options: { types: readonly string[]; signal: AbortSignal }): AsyncIterable<FollowedEvent> };
}

export interface EventToWrite {
  fileName: string;
  event: Pick<AgentEvent, 'type' | 'sessionId'> & Partial<Pick<AgentEvent, 'message' | 'directory'>>;
}

export default {
  id: 'devaim.agent-events',
  setup({ location, event }: AgentContext): () => void {
    const folder = path.join(location.directory, FOLDER);
    const subscription = new AbortController();
    const followEvents = async () => {
      for await (const followed of event.subscribe({ types: FOLLOWED_TYPES, signal: subscription.signal })) {
        await writeEvent(folder, followed).catch(() => {});
      }
    };
    followEvents().catch(() => {});
    return () => subscription.abort();
  },
};

// What devaim reads of an event of OpenCode, and in which file.
export function describeEvent({ type, data }: FollowedEvent): EventToWrite {
  const sessionId = data.sessionID;
  if (type === 'session.moved') return { fileName: LOCATION_FILE, event: { type: 'moved', sessionId, directory: data.location.directory } };
  if (type === 'session.execution.succeeded') return { fileName: EVENT_FILE, event: { type: 'idle', sessionId } };
  if (type === 'session.execution.interrupted') return { fileName: EVENT_FILE, event: { type: 'stopped', sessionId } };
  return { fileName: EVENT_FILE, event: { type: 'error', sessionId, message: data.error.message || data.error.type || 'Unknown error' } };
}

// devaim can read the file at any moment, so the file takes its name once it is whole.
async function writeEvent(folder: string, followed: FollowedEvent): Promise<void> {
  const { fileName, event } = describeEvent(followed);
  const file = path.join(folder, fileName);
  const temporaryFile = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temporaryFile, JSON.stringify({ ...event, at: new Date().toISOString() }));
  await fs.rename(temporaryFile, file);
}
