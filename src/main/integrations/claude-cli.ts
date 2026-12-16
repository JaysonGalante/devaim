import fs from 'node:fs';
import path from 'node:path';
import type { ClaudeCodeGateway, ClaudeConfigGateway } from '#main/agents/application/ports.ts';
import { parseClaudeSupportedEfforts } from '#main/agents/domain/claude-efforts.ts';
import { resolveClaudeExecutable } from '#main/agents/domain/claude-executable.ts';
import type { ClaudeMcpServer } from '#main/agents/domain/connectors.ts';
import { readJsonFile } from '#main/shared/infrastructure/json-file.ts';
import { runCommand } from '#main/shared/infrastructure/run-command.ts';
import type { PluginSkillFinder } from '#main/skills/application/ports.ts';

export const CLAUDE_INSTALLER_URL = 'https://claude.ai/install.sh';
const NPM_TIMEOUT_MS = 5000;
const HELP_TIMEOUT_MS = 5000;

interface ClaudeConfig {
  mcpServers?: Record<string, ClaudeMcpServer>;
  projects?: Record<string, { mcpServers?: Record<string, ClaudeMcpServer> }>;
}

interface ClaudeAuthStatus {
  loggedIn?: boolean;
  authMethod?: string;
  email?: string;
  orgName?: string;
  subscriptionType?: string;
}

export function createClaudeCli({
  homedir,
  installerUrl,
  findExecutable,
}: {
  homedir: string;
  installerUrl: string;
  findExecutable: () => string | null;
}) {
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

  const claudeCode: ClaudeCodeGateway = {
    installerUrl,
    findExecutable,

    async fetchAccount() {
      const executablePath = findExecutable();
      if (!executablePath) return { isInstalled: false, isLoggedIn: false };
      try {
        const status = JSON.parse(await runCommand(executablePath, ['auth', 'status'])) as ClaudeAuthStatus;
        return {
          isInstalled: true,
          isLoggedIn: Boolean(status.loggedIn),
          authMethod: status.authMethod ?? null,
          email: status.email ?? null,
          organization: status.orgName ?? null,
          plan: status.subscriptionType ?? null,
        };
      } catch {
        return { isInstalled: true, isLoggedIn: false };
      }
    },

    async fetchSupportedEfforts() {
      const executablePath = findExecutable();
      if (!executablePath) return null;
      try {
        return parseClaudeSupportedEfforts(await runCommand(executablePath, ['--help'], { timeoutMs: HELP_TIMEOUT_MS }));
      } catch {
        return null;
      }
    },

    async logOut() {
      await runCommand(findExecutable() ?? 'claude', ['auth', 'logout']);
    },
  };

  return { ...configGateway, ...claudeCode };
}

export function createClaudeExecutableFinder({
  homedir,
  overridePath,
  searchPath = () => process.env.PATH ?? '',
  fetchNpmGlobalPrefix = runNpmGlobalPrefix,
}: {
  homedir: string;
  overridePath?: string;
  searchPath?: () => string;
  fetchNpmGlobalPrefix?: () => Promise<string | null>;
}): () => string | null {
  let npmGlobalPrefix: string | null = null;
  let npmLookup: Promise<void> | null = null;
  const readNpmGlobalPrefix = () => {
    npmLookup ??= fetchNpmGlobalPrefix().then((prefix) => {
      npmGlobalPrefix = prefix;
    });
    return npmGlobalPrefix;
  };
  return () => {
    if (overridePath) return isExecutableFile(overridePath) ? overridePath : null;
    return resolveClaudeExecutable({
      searchPath: searchPath(),
      homedir,
      fetchNpmGlobalPrefix: readNpmGlobalPrefix,
      isExecutable: isExecutableFile,
    });
  };
}

async function runNpmGlobalPrefix(): Promise<string | null> {
  try {
    return (await runCommand('npm', ['prefix', '--global'], { timeoutMs: NPM_TIMEOUT_MS })).trim() || null;
  } catch {
    return null;
  }
}

function isExecutableFile(filePath: string): boolean {
  try {
    fs.accessSync(filePath, fs.constants.X_OK);
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function readDirectoryNames(directory: string): string[] {
  if (!fs.existsSync(directory)) return [];
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}
