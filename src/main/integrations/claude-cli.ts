import fs from 'node:fs';
import path from 'node:path';
import type { ClaudeConfigGateway } from '#main/agents/application/ports.ts';
import type { ClaudeMcpServer } from '#main/agents/domain/connectors.ts';
import { readJsonFile } from '#main/shared/infrastructure/json-file.ts';
import { runCommand } from '#main/shared/infrastructure/run-command.ts';
import { isCommandInstalled } from '#main/shared/infrastructure/system.ts';
import type { PluginSkillFinder } from '#main/skills/application/ports.ts';
import type { AccountsSummary } from '#shared/contract';

interface ClaudeConfig {
  mcpServers?: Record<string, ClaudeMcpServer>;
  projects?: Record<string, { mcpServers?: Record<string, ClaudeMcpServer> }>;
}

interface ClaudeAuthStatus {
  loggedIn?: boolean;
  email?: string;
  orgName?: string;
  subscriptionType?: string;
}

export function createClaudeCli({ homedir }: { homedir: string }) {
  const pluginCacheDir = path.join(homedir, '.claude', 'plugins', 'cache');

  const configGateway: ClaudeConfigGateway & PluginSkillFinder = {
    readMcpServers({ repoPath, worktreePath }) {
      const claudeConfig = readJsonFile<ClaudeConfig>(path.join(homedir, '.claude.json'), {});
      const projectMcpConfig = readJsonFile<ClaudeConfig>(path.join(worktreePath, '.mcp.json'), {});
      return {
        ...claudeConfig.mcpServers,
        ...projectMcpConfig.mcpServers,
        ...claudeConfig.projects?.[repoPath]?.mcpServers,
        ...claudeConfig.projects?.[worktreePath]?.mcpServers,
      };
    },

    findPluginSkillPath(skillName) {
      const candidates = readDirectoryNames(pluginCacheDir).flatMap((marketplace) =>
        readDirectoryNames(path.join(pluginCacheDir, marketplace)).flatMap((plugin) =>
          readDirectoryNames(path.join(pluginCacheDir, marketplace, plugin)).map((version) =>
            path.join(pluginCacheDir, marketplace, plugin, version),
          ),
        ),
      );
      return (
        candidates
          .map((versionDir) => ({ skillPath: path.join(versionDir, 'skills', skillName, 'SKILL.md'), versionDir }))
          .filter(({ skillPath }) => fs.existsSync(skillPath))
          .sort((first, second) => fs.statSync(second.versionDir).mtimeMs - fs.statSync(first.versionDir).mtimeMs)[0]?.skillPath ?? null
      );
    },
  };

  return {
    ...configGateway,

    async fetchAccount(): Promise<AccountsSummary['claudeCode']> {
      if (!isCommandInstalled('claude')) return { isInstalled: false, isLoggedIn: false };
      try {
        const status = JSON.parse(await runCommand('claude', ['auth', 'status'])) as ClaudeAuthStatus;
        return {
          isInstalled: true,
          isLoggedIn: Boolean(status.loggedIn),
          email: status.email ?? null,
          organization: status.orgName ?? null,
          plan: status.subscriptionType ?? null,
        };
      } catch {
        return { isInstalled: true, isLoggedIn: false };
      }
    },

    async logOut(): Promise<void> {
      await runCommand('claude', ['auth', 'logout']);
    },
  };
}

function readDirectoryNames(directory: string): string[] {
  if (!fs.existsSync(directory)) return [];
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}
