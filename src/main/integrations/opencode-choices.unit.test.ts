import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describeChoices } from './opencode-choices.ts';

describe('describeChoices', () => {
  it('leaves out the agents that the user cannot talk with, and a skill that has the name of a command', () => {
    const choices = describeChoices({
      agents: [
        { id: 'build', name: 'Build', mode: 'primary', hidden: false, description: 'Works.' },
        { id: 'writer', name: 'Writer', mode: 'all', hidden: false },
        { id: 'general', name: 'General', mode: 'subagent', hidden: false },
        { id: 'title', name: 'Title', mode: 'primary', hidden: true },
      ],
      commands: [{ name: 'review', description: 'Reviews.' }, { name: 'init' }],
      skills: [{ id: 'review', description: 'Another one.' }, { id: 'count', description: 'Counts.' }, { id: 'plain' }],
    });

    assert.deepEqual(choices, {
      agents: [
        { id: 'build', name: 'Build', description: 'Works.' },
        { id: 'writer', name: 'Writer', description: '' },
      ],
      commands: [
        { kind: 'command', name: 'review', description: 'Reviews.' },
        { kind: 'command', name: 'init', description: '' },
        { kind: 'skill', name: 'count', description: 'Counts.' },
        { kind: 'skill', name: 'plain', description: '' },
      ],
    });
  });
});
