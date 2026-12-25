import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PLUGIN_ENTRY_FILE = 'index.js';

// Writes a plugin of devaim in a folder of its own, and gives the address that the config of OpenCode names it by.
export function writeOpencodePlugin(pluginDirectory: string, source: string): string {
  fs.mkdirSync(pluginDirectory, { recursive: true });
  fs.writeFileSync(path.join(pluginDirectory, PLUGIN_ENTRY_FILE), source);
  return pathToFileURL(pluginDirectory).href;
}
