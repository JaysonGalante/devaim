import fs from 'node:fs';
import path from 'node:path';
import type { PluginTool } from '#main/agents/application/ports.ts';
import { writeOpencodePlugin, writeOpencodeTool } from '#main/agents/infrastructure/opencode-plugin.ts';

const PLUGINS_DIRECTORY = path.join(import.meta.dirname, '../../src/main/agents/infrastructure/plugins');

// Writes the file of a plugin of devaim where OpenCode loads it, as devaim does, and gives its address for the config.
export function shipPlugin(name: string, directory: string): string {
  return writeOpencodePlugin(directory, readPluginFile(`${name}.ts`));
}

// Writes the to-do list of the agent, as devaim does.
export function shipTodoTool(directory: string): PluginTool {
  return writeOpencodeTool(directory, { source: readPluginFile('todo-plugin.ts'), instructions: readPluginFile('todo-instructions.md') });
}

function readPluginFile(name: string): string {
  return fs.readFileSync(path.join(PLUGINS_DIRECTORY, name), 'utf8');
}
