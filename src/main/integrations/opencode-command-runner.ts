import { type SessionModel, isSameSessionModel } from '#main/agents/domain/session-model.ts';
import type { AgentCommand } from '#main/conversations/domain/agent-message.ts';
import { UserFacingError } from '#shared/errors.ts';
import { buildCommand } from './opencode-prompt.ts';
import { type OpencodeServerApi, OpencodeTimeoutError } from './opencode-server.ts';

export interface CommandRunner {
  run(command: AgentCommand, directory: string): Promise<void>;
  // Ends the wait for a command that has not given its message yet. OpenCode then drops the command.
  stop(): void;
  // The user chose this model.
  noteModel(model: SessionModel): void;
  // Puts back the model of the user, when a command left another one.
  restoreModel(): Promise<void>;
}

// Runs the commands of the config in a session. A command can run a program before it writes its message, so it can take long. It can also
// have a model of its own, which the session would keep for the messages that follow.
export function createCommandRunner(api: OpencodeServerApi, sessionID: string): CommandRunner {
  // Whether a command has run since the model of the user was last put back, and that model. Null when the session has none of its own.
  let hasRun = false;
  let userModel: SessionModel | null = null;
  let choiceCount = 0;
  let running: AbortController | null = null;
  const readModel = async () => (await api.session.get({ sessionID })).model ?? null;

  // The user can choose another one meanwhile, which counts more.
  const noteOwnModel = async () => {
    const choice = choiceCount;
    const model = await readModel();
    if (choice === choiceCount) userModel = model;
  };

  return {
    async run(command, directory) {
      const { name } = command;
      const abort = new AbortController();
      running = abort;
      if (!hasRun) await noteOwnModel();
      hasRun = true;
      try {
        await api.session.command({ sessionID, ...buildCommand(command, directory) }, { signal: abort.signal });
      } catch (error) {
        if (abort.signal.aborted) throw new UserFacingError('errors.agents.commandStopped', { command: name });
        if (error instanceof OpencodeTimeoutError) throw new UserFacingError('errors.agents.commandTooLong', { command: name });
        throw error;
      } finally {
        if (running === abort) running = null;
      }
    },
    stop() {
      running?.abort();
    },
    // A command that runs now can still change the model, after the user.
    noteModel(model) {
      userModel = model;
      choiceCount += 1;
    },
    async restoreModel() {
      if (!hasRun) return;
      const model = await readModel();
      if (userModel && !(model && isSameSessionModel(model, userModel))) await api.session.switchModel({ sessionID, model: userModel });
      hasRun = false;
    },
  };
}
