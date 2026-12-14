import { MCP_SERVER_NAME_PATTERN } from '#main/agents/domain/mcp-server-draft.ts';
import { SKILL_NAME_PATTERN } from '#main/skills/domain/core-skills.ts';

export type TerminalTarget =
  | { scope: 'project'; kind: 'agent' | 'shell' | 'setup' }
  | { scope: 'review'; reviewId: string }
  | { scope: 'mcp-auth'; serverName: string }
  | { scope: 'global'; kind: GlobalTerminalKind };

export const GLOBAL_TERMINAL_KINDS = [
  'provider-login',
  'claude-install',
  'claude-login',
  'gh-login',
  'gcloud-install',
  'gcloud-login',
  'ollama-install',
  'ollama-serve',
] as const;
export type GlobalTerminalKind = (typeof GLOBAL_TERMINAL_KINDS)[number];

const PROJECT_KINDS = ['agent', 'shell', 'setup'] as const;
const REVIEW_KIND = new RegExp(`^review:(${SKILL_NAME_PATTERN})$`);
const MCP_AUTH_KIND = new RegExp(`^mcp-auth:(${MCP_SERVER_NAME_PATTERN})$`);

export function parseTerminalKind(kind: string): TerminalTarget {
  if ((PROJECT_KINDS as readonly string[]).includes(kind)) return { scope: 'project', kind: kind as (typeof PROJECT_KINDS)[number] };
  if ((GLOBAL_TERMINAL_KINDS as readonly string[]).includes(kind)) return { scope: 'global', kind: kind as GlobalTerminalKind };
  const reviewId = kind.match(REVIEW_KIND)?.[1];
  if (reviewId) return { scope: 'review', reviewId };
  const serverName = kind.match(MCP_AUTH_KIND)?.[1];
  if (serverName) return { scope: 'mcp-auth', serverName };
  throw new Error(`Unknown terminal kind ${kind}.`);
}
