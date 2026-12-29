import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ProjectMediaFiles } from '#main/conversations/application/ports.ts';
import { findMediaTypeByName } from '#shared/media-types.ts';

export function createProjectMediaFiles(): ProjectMediaFiles {
  return {
    async find(folderPath, name) {
      try {
        const folder = await fs.realpath(folderPath);
        const named = path.resolve(folderPath, readPath(name));
        // The agent can write any path, and one of another computer would tell that computer something. So devaim looks for none out of
        // the folder. A link of the repository can still lead there: devaim follows it, then refuses what it finds.
        if (!isInside(folderPath, named) && !isInside(folder, named)) return null;
        const filePath = await fs.realpath(named);
        // The type is the one of the file that a link leads to, whatever the link says.
        const type = findMediaTypeByName(filePath);
        if (!type || !isInside(folder, filePath)) return null;
        const stats = await fs.stat(filePath);
        if (!stats.isFile()) return null;
        const media = {
          kind: type.kind,
          path: path.relative(folder, filePath).split(path.sep).join('/'),
          version: Math.round(stats.mtimeMs),
        };
        return { media, mimeType: type.mimeType, filePath, size: stats.size };
      } catch {
        // Most often, the agent names a file that is not there yet, or not any more.
        return null;
      }
    },
  };
}

function isInside(folderPath: string, filePath: string): boolean {
  const place = path.relative(folderPath, filePath);
  return place !== '..' && !place.startsWith(`..${path.sep}`) && !path.isAbsolute(place);
}

function readPath(name: string): string {
  return name.startsWith('file:') ? fileURLToPath(name) : name;
}
