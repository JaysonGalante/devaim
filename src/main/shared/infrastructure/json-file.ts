import fs from 'node:fs';
import path from 'node:path';

export function readJsonFile<Value>(filePath: string, fallback: Value): Value {
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as Value;
}

export function writeJsonFile(filePath: string, value: unknown): void {
  writeFileAtomically(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

export function writeFileAtomically(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(temporaryPath, content);
  fs.renameSync(temporaryPath, filePath);
}

export function readTextFile(filePath: string): string | null {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
}
