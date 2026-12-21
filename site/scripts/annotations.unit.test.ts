import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { ANNOTATIONS, splitNote, toNoteText } from '../annotations.ts';
import { LANGUAGES } from './content-map.ts';
import { REPOSITORY_ROOT } from './paths.ts';

const LOCALES = Object.fromEntries(
  LANGUAGES.map((language) => [
    language,
    JSON.parse(fs.readFileSync(path.join(REPOSITORY_ROOT, 'src', 'shared', 'i18n', 'locales', `${language}.json`), 'utf8')) as Record<
      string,
      string
    >,
  ]),
);

const MAX_WORDS = 20;
// Labels of the app that a note may use as plain words: they do not name a control there.
const PLAIN_WORDS = ['Trello card', 'Carte Trello'];
const markers = Object.entries(ANNOTATIONS).flatMap(([image, list]) =>
  list.map((marker, index) => ({ image, number: index + 1, ...marker })),
);

describe('ANNOTATIONS', () => {
  it('names screenshots that exist in every language of the help', () => {
    const missing = Object.keys(ANNOTATIONS).flatMap((image) =>
      LANGUAGES.map((language) => `docs/help/images/${language}/${image}.png`).filter(
        (file) => !fs.existsSync(path.join(REPOSITORY_ROOT, file)),
      ),
    );

    assert.deepEqual(missing, []);
  });

  it('places every marker inside its image', () => {
    const places = markers.flatMap(({ image, number, x, y, at }) => [
      { image, number, x, y },
      ...Object.values(at ?? {}).map((place) => ({ image, number, ...place })),
    ]);

    const outside = places
      .filter(({ x, y }) => !(x > 0 && x < 100 && y > 0 && y < 100))
      .map(({ image, number }) => `${image} ${String(number)}`);

    assert.deepEqual(outside, []);
  });

  it('gives every marker a note in every language, in simple English and French: 20 words at most', () => {
    const wrong = markers.flatMap(({ image, number, note }) =>
      LANGUAGES.filter((language) => {
        const words = toNoteText(note[language]).trim().split(/\s+/).filter(Boolean).length;
        return words === 0 || words > MAX_WORDS;
      }).map((language) => `${image} ${String(number)} ${language}`),
    );

    assert.deepEqual(wrong, []);
  });

  it('names each button with the exact words of one label of the app, the same label in each language', () => {
    const wrong = markers.flatMap(({ image, number, note }) => {
      const english = splitNote(note.en).filter(({ isName }) => isName);
      const french = splitNote(note.fr).filter(({ isName }) => isName);
      if (english.length !== french.length)
        return [`${image} ${String(number)}: ${String(english.length)} names in English, ${String(french.length)} in French`];
      return english.flatMap((name, index) => {
        const frenchName = french[index]?.text ?? '';
        const isLabel = Object.keys(LOCALES.en ?? {}).some((key) => LOCALES.en?.[key] === name.text && LOCALES.fr?.[key] === frenchName);
        return isLabel ? [] : [`${image} ${String(number)}: "${name.text}" / "${frenchName}"`];
      });
    });

    assert.deepEqual(wrong, []);
  });

  it('writes no label of the app outside bold, and marks names with ** only', () => {
    const wrong = markers.flatMap(({ image, number, note }) =>
      LANGUAGES.flatMap((language) => {
        const plain = splitNote(note[language])
          .filter(({ isName }) => !isName)
          .map(({ text }) => text)
          .join(' ');
        const labels = Object.values(LOCALES[language] ?? {}).filter(
          (label) => label.trim().split(/\s+/).length >= 2 && !label.includes('{'),
        );
        const unmarked = labels
          .filter((label) => plain.includes(label) && !PLAIN_WORDS.includes(label))
          .map((label) => `"${label}" without bold`);
        const otherMarks = note[language].includes('__') ? ['__ instead of **'] : [];
        return [...unmarked, ...otherMarks].map((problem) => `${image} ${String(number)} ${language}: ${problem}`);
      }),
    );

    assert.deepEqual(wrong, []);
  });
});

describe('splitNote', () => {
  it('sets the names of buttons apart from the text', () => {
    const parts = splitNote('**Run** starts the review. Follow the **Session**.');

    assert.deepEqual(parts, [
      { text: 'Run', isName: true },
      { text: ' starts the review. Follow the ', isName: false },
      { text: 'Session', isName: true },
      { text: '.', isName: false },
    ]);
  });
});
