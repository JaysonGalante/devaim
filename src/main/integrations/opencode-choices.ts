import type { AgentInfo, CommandInfo, OpenCodeEvent, SkillInfo } from '@opencode/client';
import type { CommandChoice, MessageChoices } from '#shared/contract';
import type { OpencodeServerApi } from './opencode-server.ts';

// The events of OpenCode that tell of other choices, such as once it has loaded the folder of the project, just after its start.
export const CHOICE_EVENT_TYPES = ['agent.updated', 'command.updated', 'skill.updated'] as const satisfies ReadonlyArray<
  OpenCodeEvent['type']
>;

export async function readChoices(api: OpencodeServerApi, directory: string): Promise<MessageChoices> {
  const location = { directory };
  const [agents, commands, skills] = await Promise.all([
    api.agent.list({ location }),
    api.command.list({ location }),
    api.skill.list({ location }),
  ]);
  return describeChoices({ agents: agents.data, commands: commands.data, skills: skills.data });
}

export function describeChoices({
  agents,
  commands,
  skills,
}: {
  agents: ReadonlyArray<Pick<AgentInfo, 'id' | 'name' | 'description' | 'mode' | 'hidden'>>;
  commands: readonly CommandInfo[];
  skills: ReadonlyArray<Pick<SkillInfo, 'id' | 'description'>>;
}): MessageChoices {
  const names = new Set(commands.map(({ name }) => name));
  return {
    agents: agents
      .filter(({ mode, hidden }) => mode !== 'subagent' && !hidden)
      .map(({ id, name, description = '' }) => ({ id, name, description })),
    commands: [
      ...commands.map(({ name, description = '' }): CommandChoice => ({ kind: 'command', name, description })),
      // OpenCode runs the command when both have the same name.
      ...skills
        .filter(({ id }) => !names.has(id))
        .map(({ id, description = '' }): CommandChoice => ({ kind: 'skill', name: id, description })),
    ],
  };
}
