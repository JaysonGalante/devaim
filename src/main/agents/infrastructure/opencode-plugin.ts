import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { PluginTool } from '../application/ports.ts';

const PLUGIN_ENTRY_FILE = 'index.ts';
const INSTRUCTIONS_FILE = 'instructions.md';

// Writes a plugin of devaim (plugins/) in a folder of its own, and gives the address that the config of OpenCode names it
// by. OpenCode reads TypeScript, so source is the file as it is. The folder is emptied first: an older devaim wrote an
// index.js there, which OpenCode could load instead.
export function writeOpencodePlugin(pluginDirectory: string, source: string): string {
  fs.rmSync(pluginDirectory, { recursive: true, force: true });
  fs.mkdirSync(pluginDirectory, { recursive: true });
  fs.writeFileSync(path.join(pluginDirectory, PLUGIN_ENTRY_FILE), source);
  return pathToFileURL(pluginDirectory).href;
}

// Writes a plugin that gives the agent a tool, with the file that tells the agent when to use it.
export function writeOpencodeTool(pluginDirectory: string, { source, instructions }: { source: string; instructions: string }): PluginTool {
  const pluginUrl = writeOpencodePlugin(pluginDirectory, source);
  const instructionsPath = path.join(pluginDirectory, INSTRUCTIONS_FILE);
  fs.writeFileSync(instructionsPath, instructions);
  return { pluginUrl, instructionsPath };
}
