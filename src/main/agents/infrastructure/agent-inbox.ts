import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { readTextFile, writeFileAtomically } from '#main/shared/infrastructure/json-file.ts';
import { UserFacingError } from '#shared/errors.ts';
import type { AgentInbox } from '../application/ports.ts';
import type { AgentMessageAnswer } from '../domain/agent-message.ts';
import {
  AGENT_INBOX_VARIABLE,
  ANSWER_EXTENSION,
  MESSAGE_EXTENSION,
  NO_SESSION_ERROR,
  TAKEN_EXTENSION,
} from './plugins/agent-message-plugin.ts';

// An agent that starts takes its messages once OpenCode has loaded its plugins.
const ANSWER_TIMEOUT_MS = 10_000;
const ANSWER_READ_INTERVAL_MS = 50;

interface MessageFiles {
  message: string;
  taken: string;
  answer: string;
}

// The inboxes are in a folder of devaim, not in the worktree: a repository could else bring messages of its own.
export function createAgentInbox({
  directory,
  timeoutMs = ANSWER_TIMEOUT_MS,
}: {
  directory: () => string;
  timeoutMs?: number;
}): AgentInbox {
  const findInbox = (projectId: string) => path.join(directory(), projectId);
  return {
    open(projectId) {
      const inbox = findInbox(projectId);
      fs.rmSync(inbox, { recursive: true, force: true });
      fs.mkdirSync(inbox, { recursive: true, mode: 0o700 });
      return { [AGENT_INBOX_VARIABLE]: inbox };
    },
    async send(projectId, message) {
      const files = nameFiles(path.join(findInbox(projectId), randomUUID()));
      writeFileAtomically(files.message, JSON.stringify(message));
      try {
        const answer = (await waitForAnswer(files, timeoutMs)) ?? (isTaken(files) ? await waitForAnswer(files, timeoutMs) : null);
        if (!answer) throw new UserFacingError('errors.agents.messageNotTaken');
        if (answer.error === NO_SESSION_ERROR) throw new UserFacingError('errors.agents.noSessionOpen');
        if (answer.error !== null) throw new UserFacingError('errors.agents.messageRefused', { reason: answer.error });
      } finally {
        for (const file of Object.values(files)) fs.rmSync(file, { force: true });
      }
    },
  };
}

function nameFiles(file: string): MessageFiles {
  return { message: `${file}${MESSAGE_EXTENSION}`, taken: `${file}${TAKEN_EXTENSION}`, answer: `${file}${ANSWER_EXTENSION}` };
}

async function waitForAnswer({ answer }: MessageFiles, timeoutMs: number): Promise<AgentMessageAnswer | null> {
  const deadline = Date.now() + timeoutMs;
  do {
    const content = readTextFile(answer);
    if (content !== null) return JSON.parse(content) as AgentMessageAnswer;
    await setTimeout(ANSWER_READ_INTERVAL_MS);
  } while (Date.now() < deadline);
  return null;
}

// Whether the agent took a message that it has not answered. If not, takes the message back, so that it does not arrive
// after the user was told that it did not. It is gone with its inbox when the agent started again meanwhile.
function isTaken({ message, taken }: MessageFiles): boolean {
  fs.rmSync(message, { force: true });
  return fs.existsSync(taken);
}
