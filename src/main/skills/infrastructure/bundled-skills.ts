import fs from 'node:fs';
import path from 'node:path';
import { buildUnpackedAppPath } from '#main/shared/infrastructure/unpacked-app-path.ts';
import type { BundledSkills } from '../application/ports.ts';
import { SKILL_FILE_NAME } from '../domain/core-skills.ts';

export function createBundledSkills({ appPath }: { appPath: () => string }): BundledSkills {
  return {
    findBundledSkillPath(skillName) {
      const skillPath = path.join(buildUnpackedAppPath(appPath()), 'skills', skillName, SKILL_FILE_NAME);
      return fs.existsSync(skillPath) ? skillPath : null;
    },
  };
}
