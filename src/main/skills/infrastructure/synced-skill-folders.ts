import fs from 'node:fs';
import path from 'node:path';
import type { SyncedSkillFolders } from '../application/ports.ts';
import { SKILL_FILE_NAME } from '../domain/core-skills.ts';

export function createSyncedSkillFolders({ directory }: { directory: () => string }): SyncedSkillFolders {
  const buildFolderPath = (skillId: string) => path.join(directory(), skillId);
  return {
    buildSkillFilePath: (skillId) => path.join(buildFolderPath(skillId), SKILL_FILE_NAME),
    has: (skillId) => fs.existsSync(path.join(buildFolderPath(skillId), SKILL_FILE_NAME)),
    async replace(skillId, download) {
      fs.mkdirSync(directory(), { recursive: true });
      const downloadDirectory = fs.mkdtempSync(path.join(directory(), `.${skillId}-`));
      try {
        await download(downloadDirectory);
        if (!fs.existsSync(path.join(downloadDirectory, SKILL_FILE_NAME))) throw new Error(`The folder has no ${SKILL_FILE_NAME}.`);
        fs.rmSync(buildFolderPath(skillId), { recursive: true, force: true });
        fs.renameSync(downloadDirectory, buildFolderPath(skillId));
      } finally {
        fs.rmSync(downloadDirectory, { recursive: true, force: true });
      }
    },
    remove(skillId) {
      fs.rmSync(buildFolderPath(skillId), { recursive: true, force: true });
    },
  };
}
