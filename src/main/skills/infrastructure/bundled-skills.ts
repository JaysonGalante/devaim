import fs from 'node:fs';
import path from 'node:path';
import { buildUnpackedAppPath } from '#main/shared/infrastructure/unpacked-app-path.ts';
import type { BundledSkills } from '../application/ports.ts';
import { SKILL_FILE_NAME } from '../domain/core-skills.ts';

// The skills shipped with the app are in app.asar.unpacked/skills, where an agent can read them. That path changes at
// each launch of an AppImage (a new /tmp/.mount_ folder) or of a translocated macOS app, while a brief keeps the path it
// was written with. So at start devaim copies them to a fixed folder of its user data, and names that copy once it is
// up to date; the copy follows each update of the app.
export function createBundledSkills({ appPath, copyDirectory }: { appPath: () => string; copyDirectory: () => string }): BundledSkills {
  const shippedDirectory = () => path.join(buildUnpackedAppPath(appPath()), 'skills');
  let isCopyCurrent = false;
  return {
    copyShippedSkills() {
      isCopyCurrent = false;
      fs.mkdirSync(path.dirname(copyDirectory()), { recursive: true });
      // A folder of its own, so that two devaim started at once never copy into each other's.
      const stagingDirectory = fs.mkdtempSync(`${copyDirectory()}.staging-`);
      try {
        fs.cpSync(shippedDirectory(), stagingDirectory, { recursive: true });
        fs.rmSync(copyDirectory(), { recursive: true, force: true });
        fs.renameSync(stagingDirectory, copyDirectory());
      } finally {
        fs.rmSync(stagingDirectory, { recursive: true, force: true });
      }
      isCopyCurrent = true;
    },
    findBundledSkillPath(skillName) {
      const directories = isCopyCurrent ? [copyDirectory(), shippedDirectory()] : [shippedDirectory()];
      return (
        directories.map((directory) => path.join(directory, skillName, SKILL_FILE_NAME)).find((skillPath) => fs.existsSync(skillPath)) ??
        null
      );
    },
  };
}
