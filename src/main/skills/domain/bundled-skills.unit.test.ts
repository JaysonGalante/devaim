import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe } from 'node:test';
import { fileURLToPath } from 'node:url';
import { itParam } from '#test-support/it-param.ts';
import { BUILT_IN_SKILLS } from './core-skills.ts';

const SKILLS_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'skills');
const INTERNAL_NAME = /360|snowflake|datadog|mongo|retool|#\d{3,}/i;
const DEVAIM_SKILLS = BUILT_IN_SKILLS.filter(({ source }) => source.kind === 'github' && source.repo === 'JaysonGalante/devaim');

describe('the skills of devaim', () => {
  itParam(
    'ships ${value.name} with its name and description, and no internal name in any of its files',
    DEVAIM_SKILLS.map(({ name }) => ({ name })),
    ({ name }) => {
      const skillDirectory = path.join(SKILLS_DIRECTORY, name);
      const content = fs.readFileSync(path.join(skillDirectory, 'SKILL.md'), 'utf8');

      const internalNames = fs
        .readdirSync(skillDirectory, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .flatMap((entry) => {
          const filePath = path.join(entry.parentPath, entry.name);
          const internalName = fs.readFileSync(filePath, 'utf8').match(INTERNAL_NAME)?.[0];
          return internalName ? [`${path.relative(skillDirectory, filePath)}: ${internalName}`] : [];
        });

      assert.match(content, new RegExp(`^---\\nname: ${name}\\ndescription: .+\\n---\\n`));
      assert.deepEqual(internalNames, []);
    },
  );
});
