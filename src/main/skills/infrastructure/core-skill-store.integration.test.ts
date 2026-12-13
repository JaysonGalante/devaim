import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { DEFAULT_CORE_SKILLS } from '../domain/core-skills.ts';
import { createCoreSkillStore } from './core-skill-store.ts';

describe('createCoreSkillStore', () => {
  it('keeps the defaults of the project types the user never changed', () => {
    const filePath = path.join(createTemporaryDirectory(), 'core-skills.json');
    const store = createCoreSkillStore({ filePath: () => filePath });

    store.saveSkillsOfType('bug', []);

    assert.deepEqual(
      store.fetchAll(),
      DEFAULT_CORE_SKILLS.filter(({ projectType }) => projectType !== 'bug'),
    );
  });

  it('goes back to the defaults of a project type saved as null', () => {
    const filePath = path.join(createTemporaryDirectory(), 'core-skills.json');
    const store = createCoreSkillStore({ filePath: () => filePath });
    store.saveSkillsOfType('feature', []);

    store.saveSkillsOfType('feature', null);

    assert.deepEqual(store.fetchAll(), DEFAULT_CORE_SKILLS);
  });
});
