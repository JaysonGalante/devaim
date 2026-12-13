import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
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
});
