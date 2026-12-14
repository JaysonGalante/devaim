import fs from 'node:fs';
import path from 'node:path';
import type { BundledSkills } from '../application/ports.ts';
import { SKILL_FILE_NAME } from '../domain/core-skills.ts';

export function createBundledSkills({ directory }: { directory: () => string }): BundledSkills {
  return {
    findBundledSkillPath(skillName) {
      const skillPath = path.join(directory(), skillName, SKILL_FILE_NAME);
      return fs.existsSync(skillPath) ? skillPath : null;
    },
  };
}
