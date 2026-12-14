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
        return JSON.parse(content) as Record<string, unknown>;
      } catch {
        return null;
      }
    },
    writeConfig: (config) => writeJsonFile(findConfigPath(), config),
    readInstructions: () => readTextFile(path.join(configDir, 'AGENTS.md')),
    writeInstructions: (content) => writeFileAtomically(path.join(configDir, 'AGENTS.md'), content),
    hasFile: (kind, name) =>
      fs.existsSync(kind === 'skill' ? path.join(configDir, FOLDERS.skill, name) : path.join(configDir, FOLDERS[kind], `${name}.md`)),
    writeFile: (kind, name, content) => writeFileAtomically(path.join(configDir, FOLDERS[kind], `${name}.md`), content),
    copySkill: (name, sourceDirectory) => fs.cpSync(sourceDirectory, path.join(configDir, FOLDERS.skill, name), { recursive: true }),
  };
}
