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
  const existingFile = findExistingFile(filePath);
  const targetPath = existingFile?.path ?? filePath;
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const temporaryPath = `${targetPath}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temporaryPath, content, { mode: existingFile?.mode });
    if (existingFile) fs.chmodSync(temporaryPath, existingFile.mode);
    fs.renameSync(temporaryPath, targetPath);
  } catch (error) {
    // Such as on a full disk: the folder can be one of the user.
    removeIfPossible(temporaryPath);
    throw error;
  }
}

export function readTextFile(filePath: string): string | null {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
}

// Never hides the error that came first.
function removeIfPossible(filePath: string): void {
  try {
    fs.rmSync(filePath, { force: true });
  } catch {
    // It stays, as in a folder that is closed meanwhile.
  }
}

function findExistingFile(filePath: string): { path: string; mode: number } | null {
  if (!fs.existsSync(filePath)) return null;
  const realPath = fs.realpathSync(filePath);
  return { path: realPath, mode: fs.statSync(realPath).mode & 0o7777 };
}
