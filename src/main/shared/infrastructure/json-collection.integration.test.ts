import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { describeError } from '#shared/errors.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createJsonCollection } from './json-collection.ts';

interface Note {
  id: string;
  text: string;
}

function createNotes(insertPosition: 'first' | 'last' = 'last') {
  const filePath = path.join(createTemporaryDirectory(), 'notes.json');
  return createJsonCollection<Note>({ filePath: () => filePath, itemLabel: 'note', insertPosition });
}

describe('createJsonCollection', () => {
  itParam(
    'inserts the new items ${value.insertPosition}',
    [
      { insertPosition: 'first', expectedIds: ['b', 'a'] },
      { insertPosition: 'last', expectedIds: ['a', 'b'] },
    ] as const,
    ({ insertPosition, expectedIds }) => {
      const notes = createNotes(insertPosition);
      notes.insert({ id: 'a', text: 'A' });

      notes.insert({ id: 'b', text: 'B' });

      assert.deepEqual(
        notes.fetchAll().map((note) => note.id),
        expectedIds,
      );
    },
  );

  it('merges the changes of an update and saves them', () => {
    const notes = createNotes();
    notes.insert({ id: 'a', text: 'A' });

    const updatedNote = notes.update('a', { text: 'Changed' });

    assert.deepEqual(updatedNote, { id: 'a', text: 'Changed' });
    assert.deepEqual(notes.fetch('a'), { id: 'a', text: 'Changed' });
  });

  it('removes an item', () => {
    const notes = createNotes();
    notes.insert({ id: 'a', text: 'A' });

    notes.remove('a');

    assert.equal(notes.has('a'), false);
  });

  itParam(
    'names the missing item when ${value.label} it',
    [
      { label: 'fetching', act: (notes: ReturnType<typeof createNotes>) => notes.fetch('missing') },
      { label: 'updating', act: (notes: ReturnType<typeof createNotes>) => notes.update('missing', { text: 'x' }) },
    ],
    ({ act }) => {
      const notes = createNotes();

      const run = () => act(notes);

      assert.throws(run, /No note with id missing/);
    },
  );

  itParam(
    'names the file that it cannot read, and never writes over it: ${value.content}',
    [
      { content: '[{ "id": "a", ', reason: /JSON/ },
      { content: '{}', reason: /^It does not hold a list\.$/ },
      { content: 'null', reason: /^It does not hold a list\.$/ },
    ],
    ({ content, reason }) => {
      const filePath = path.join(createTemporaryDirectory(), 'notes.json');
      const notes = createJsonCollection<Note>({ filePath: () => filePath, itemLabel: 'note', insertPosition: 'last' });
      fs.writeFileSync(filePath, content);

      const errors = [() => notes.fetchAll(), () => notes.insert({ id: 'b', text: 'B' }), () => notes.remove('a')].map(catchError);

      for (const error of errors) {
        const { key, params } = describeError(error);
        assert.deepEqual({ key, path: params?.path }, { key: 'errors.files.unreadable', path: filePath });
        assert.match(String(params?.reason), reason);
      }
      assert.equal(fs.readFileSync(filePath, 'utf8'), content);
    },
  );
});

function catchError(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return null;
}
