import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildCommand, buildPrompt } from './opencode-prompt.ts';

const NOTES = { kind: 'upload', name: 'notes.txt', mimeType: 'text/plain', content: 'Q291bnQ=' } as const;

describe('buildPrompt', () => {
  it('gives a text alone as it is', () => {
    const prompt = buildPrompt({ text: 'Fix the count.' }, '/worktrees/main');

    assert.deepEqual(prompt, { text: 'Fix the count.' });
  });

  it('keeps what the user asked with a button of devaim', () => {
    const request = { kind: 'fix', subject: 'Count the users' } as const;

    const prompt = buildPrompt({ text: 'Implement it.', request }, '/worktrees/main');

    assert.deepEqual(prompt, { text: 'Implement it.', metadata: { devaim: { request } } });
  });

  it('says where the text names each file and the skill, and what the user wrote', () => {
    const text = 'Read the brief first. /count @src/a b.ts';

    const prompt = buildPrompt(
      { text, writtenText: '/count @src/a b.ts', skillId: 'count', files: [{ kind: 'project-file', path: 'src/a b.ts' }, NOTES] },
      '/worktrees/main',
    );

    assert.deepEqual(prompt, {
      text,
      files: [
        { uri: 'file:///worktrees/main/src/a%20b.ts', name: 'src/a b.ts', mention: { start: 29, end: 40, text: '@src/a b.ts' } },
        { uri: 'data:text/plain;base64,Q291bnQ=', name: 'notes.txt' },
      ],
      skills: [{ id: 'count', mention: { start: 22, end: 28, text: '/count' } }],
      metadata: { devaim: { writtenText: '/count @src/a b.ts' } },
    });
  });
});

describe('buildCommand', () => {
  it('gives the words of the user to the command, and the files with no place in the text, which the command writes', () => {
    const command = buildCommand(
      { name: 'greet', words: 'Eve, see @src/count.ts', files: [{ kind: 'project-file', path: 'src/count.ts' }] },
      '/worktrees/main',
    );

    assert.deepEqual(command, {
      name: 'greet',
      text: 'Eve, see @src/count.ts',
      files: [{ uri: 'file:///worktrees/main/src/count.ts', name: 'src/count.ts' }],
    });
  });
});
