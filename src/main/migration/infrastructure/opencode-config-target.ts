import fs from 'node:fs';
import path from 'node:path';
import { readTextFile, writeFileAtomically, writeJsonFile } from '#main/shared/infrastructure/json-file.ts';
import type { OpencodeConfigTarget } from '../application/import-settings.ts';

const CONFIG_FILES = ['opencode.json', 'opencode.jsonc'];
const FOLDERS = { command: 'command', agent: 'agent', skill: 'skill' } as const;

export function createOpencodeConfigTarget(configDir: string): OpencodeConfigTarget {
  const findConfigPath = () =>
    CONFIG_FILES.map((fileName) => path.join(configDir, fileName)).find((filePath) => fs.existsSync(filePath)) ??
    path.join(configDir, 'opencode.json');

  return {
    findConfigPath,
    readConfig() {
      const content = readTextFile(findConfigPath());
      if (content === null) return { $schema: 'https://opencode.ai/config.json' };
      try {
        const parsed: unknown = JSON.parse(content);
        return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
      } catch {
        return null;
      }
    },
    writeConfig(config) {
      const configPath = findConfigPath();
      if (fs.existsSync(configPath)) fs.accessSync(configPath, fs.constants.W_OK);
      writeJsonFile(configPath, config);
    },
    readInstructions: () => readTextFile(path.join(configDir, 'AGENTS.md')),
    writeInstructions: (content) => writeFileAtomically(path.join(configDir, 'AGENTS.md'), content),
    hasFile: (kind, name) =>
      fs.existsSync(kind === 'skill' ? path.join(configDir, FOLDERS.skill, name) : path.join(configDir, FOLDERS[kind], `${name}.md`)),
    writeFile: (kind, name, content) => writeFileAtomically(path.join(configDir, FOLDERS[kind], `${name}.md`), content),
    copySkill: (name, sourceDirectory) => fs.cpSync(sourceDirectory, path.join(configDir, FOLDERS.skill, name), { recursive: true }),
  };
}
