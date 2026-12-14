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
    'ships ${value.name} with its name and description, and no internal name',
    DEVAIM_SKILLS.map(({ name }) => ({ name })),
    ({ name }) => {
      const content = fs.readFileSync(path.join(SKILLS_DIRECTORY, name, 'SKILL.md'), 'utf8');

      const internalName = content.match(INTERNAL_NAME)?.[0] ?? null;

      assert.match(content, new RegExp(`^---\\nname: ${name}\\ndescription: .+\\n---\\n`));
      assert.equal(internalName, null);
    },
  );
});
