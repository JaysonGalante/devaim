import fs from 'node:fs';
import path from 'node:path';
import { convertClaudeMcpServer, type ClaudeMcpServer } from '#main/agents/domain/connectors.ts';
import type { ImportedMemoryFile } from '#main/memories/application/manage-memories.ts';
import { MEMORY_INDEX, buildClaudeMemoryDirectory, findIndexLineForFile, isMemoryFileName } from '#main/memories/domain/memory.ts';
import { readJsonFile, readTextFile } from '#main/shared/infrastructure/json-file.ts';
import type { OrchestratorSnapshot, OrchestratorSource } from '../application/import-settings.ts';

interface ClaudeSettings {
  permissions?: { allow?: string[]; deny?: string[] };
  effortLevel?: string;
  autoMode?: boolean | { enabled?: boolean };
  enabledPlugins?: Record<string, boolean>;
}

export function createClaudeCodeSource({
  homedir,
  readMcpServers,
}: {
  homedir: string;
  readMcpServers: (paths: { repoPath: string; worktreePath: string }) => Record<string, ClaudeMcpServer>;
}): OrchestratorSource {
  const claudeDir = path.join(homedir, '.claude');

  return {
    name: 'Claude Code',
    readMemories: (repoPaths) => readClaudeMemories(homedir, repoPaths),
    readSnapshot(repoPaths): OrchestratorSnapshot {
      const primaryRepoPath = repoPaths[0] ?? '';
      const settingsFiles = [
        path.join(claudeDir, 'settings.json'),
        ...(primaryRepoPath
          ? [path.join(primaryRepoPath, '.claude', 'settings.json'), path.join(primaryRepoPath, '.claude', 'settings.local.json')]
          : []),
      ];
      const allSettings = settingsFiles.map((filePath) => readJsonFile<ClaudeSettings>(filePath, {}));
      const userSettings = allSettings[0] ?? {};
      return {
        memories: readClaudeMemories(homedir, repoPaths),
        instructions: readTextFile(path.join(claudeDir, 'CLAUDE.md')),
        mcpServers: Object.fromEntries(
          Object.entries(readMcpServers({ repoPath: primaryRepoPath, worktreePath: primaryRepoPath })).map(([name, server]) => [
            name,
            convertClaudeMcpServer(server),
          ]),
        ),
        permissions: {
          allow: allSettings.flatMap((settings) => settings.permissions?.allow ?? []),
          deny: allSettings.flatMap((settings) => settings.permissions?.deny ?? []),
        },
        commands: readMarkdownFiles(path.join(claudeDir, 'commands')),
        agents: readMarkdownFiles(path.join(claudeDir, 'agents')),
        skills: findEnabledPluginSkills(path.join(claudeDir, 'plugins', 'cache'), userSettings.enabledPlugins ?? {}),
        effortLevel: userSettings.effortLevel ?? null,
        isAutoMode: typeof userSettings.autoMode === 'object' ? userSettings.autoMode.enabled !== false : Boolean(userSettings.autoMode),
      };
    },
  };
}

function readClaudeMemories(homedir: string, repoPaths: string[]): ImportedMemoryFile[] {
  const seenFiles = new Set<string>();
  const memories: ImportedMemoryFile[] = [];
  for (const repoPath of repoPaths) {
    if (!repoPath) continue;
    const directory = buildClaudeMemoryDirectory(homedir, repoPath);
    if (!fs.existsSync(directory)) continue;
    const indexContent = readTextFile(path.join(directory, MEMORY_INDEX));
    for (const fileName of fs.readdirSync(directory).sort()) {
      if (!isMemoryFileName(fileName)) continue;
      const key = fileName.toLowerCase();
      if (seenFiles.has(key)) continue;
      const content = readTextFile(path.join(directory, fileName));
      if (content === null) continue;
      seenFiles.add(key);
      memories.push({ fileName, content, indexLine: findIndexLineForFile(indexContent, fileName) });
    }
  }
  return memories;
}

function readMarkdownFiles(directory: string): Array<{ name: string; content: string }> {
  if (!fs.existsSync(directory)) return [];
  return fs
    .readdirSync(directory)
    .filter((fileName) => fileName.endsWith('.md'))
    .map((fileName) => ({ name: fileName.slice(0, -'.md'.length), content: fs.readFileSync(path.join(directory, fileName), 'utf8') }));
}

function findEnabledPluginSkills(cacheDir: string, enabledPlugins: Record<string, boolean>): Array<{ name: string; directory: string }> {
  return Object.entries(enabledPlugins)
    .filter(([, isEnabled]) => isEnabled)
    .flatMap(([pluginId]) => {
      const [plugin, marketplace] = pluginId.split('@');
      const pluginDir = path.join(cacheDir, marketplace ?? '', plugin ?? '');
      const latestVersion = listDirectories(pluginDir).sort(
        (first, second) => fs.statSync(path.join(pluginDir, second)).mtimeMs - fs.statSync(path.join(pluginDir, first)).mtimeMs,
      )[0];
      if (!latestVersion) return [];
      const skillsDir = path.join(pluginDir, latestVersion, 'skills');
      return listDirectories(skillsDir)
        .filter((skill) => fs.existsSync(path.join(skillsDir, skill, 'SKILL.md')))
        .map((skill) => ({ name: skill, directory: path.join(skillsDir, skill) }));
    });
}

function listDirectories(directory: string): string[] {
  if (!fs.existsSync(directory)) return [];
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}
