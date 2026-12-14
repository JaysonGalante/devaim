import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { BUILT_IN_SKILLS, buildCoreSkill } from '../domain/core-skills.ts';
import { createCoreSkillStore } from './core-skill-store.ts';

function createStore() {
  const filePath = path.join(createTemporaryDirectory(), 'core-skills.json');
  return createCoreSkillStore({ filePath: () => filePath });
}

describe('createCoreSkillStore', () => {
  it('lists the built-in skills, turned on, when nothing is stored', () => {
    const store = createStore();

    const skills = store.fetchAll();

    assert.deepEqual(skills, BUILT_IN_SKILLS);
  });

  it('keeps the built-in skills of a type next to the added ones, with the turned-off ones marked', () => {
    const store = createStore();
    const triage = buildCoreSkill({ projectType: 'bug', name: 'bug-triage', source: { kind: 'plugin' }, usage: 'brief' }, []);
    store.saveAddedSkills('bug', [triage]);

    store.saveDisabledSkillIds('bug', ['bug-investigate-bug']);

    assert.deepEqual(
      store
        .fetchAll()
        .filter(({ projectType }) => projectType === 'bug')
        .map(({ id, isBuiltIn, isEnabled }) => `${id} ${isBuiltIn} ${isEnabled}`),
      ['bug-investigation-fundamentals true true', 'bug-investigate-bug true false', 'bug-bug-triage false true'],
    );
  });

  it('reads the skills saved by #17 as added and turned-off skills', () => {
    const filePath = path.join(createTemporaryDirectory(), 'core-skills.json');
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        bug: [
          {
            id: 'bug-investigate-bug',
            projectType: 'bug',
            name: 'investigate-bug',
            source: { kind: 'repository', path: '.claude/skills/investigate-bug' },
          },
          { id: 'bug-bug-triage', projectType: 'bug', name: 'bug-triage', source: { kind: 'plugin' } },
        ],
        feature: [
          {
            id: 'feature-functional-review',
            projectType: 'feature',
            name: 'functional-review',
            source: { kind: 'repository', path: '.claude/skills/functional-review' },
          },
        ],
      }),
    );
    const store = createCoreSkillStore({ filePath: () => filePath });

    const skills = store.fetchAll();

    assert.deepEqual(
      skills.map(({ id, usage, isBuiltIn, isEnabled }) => `${id} ${usage} ${isBuiltIn} ${isEnabled}`),
      [
        'bug-investigation-fundamentals brief true true',
        'bug-investigate-bug brief true true',
        'bug-bug-triage brief false true',
        'dri-dri-fundamentals brief true true',
        'feature-feature-fundamentals brief true true',
        'feature-functional-review review true true',
        'feature-accessibility-check review true false',
        'feature-fresh-review review true false',
        'feature-ui-regression-hunt review true false',
      ],
    );
  });

  it('hides an added skill that a later release ships as a built-in skill', () => {
    const store = createStore();
    store.saveAddedSkills('bug', [
      {
        id: 'bug-investigate-bug',
        projectType: 'bug',
        name: 'investigate-bug',
        source: { kind: 'plugin' },
        usage: 'brief',
        isBuiltIn: false,
        isEnabled: true,
      },
    ]);

    const skills = store.fetchAll();

    assert.deepEqual(
      skills.filter(({ id }) => id === 'bug-investigate-bug').map(({ isBuiltIn }) => isBuiltIn),
      [true],
    );
  });
});
