import fs from 'node:fs';
import path from 'node:path';

// Reads a file of a folder, given its path from there. Null when there is none, or when the path or a link leads out of the
// folder. What devaim reads there can be sent to others.
export function readFileInside(folderPath: string, relativePath: string): Buffer | null {
  const filePath = path.join(folderPath, relativePath);
  if (!fs.existsSync(filePath)) return null;
  const realFilePath = fs.realpathSync(filePath);
  const isInside = realFilePath.startsWith(`${fs.realpathSync(folderPath)}${path.sep}`);
  return isInside && fs.statSync(realFilePath).isFile() ? fs.readFileSync(realFilePath) : null;
}
