import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '../../test/support/it-param.ts';
import { listBodyImages, parseRoadmap, toPlainText } from './roadmap.ts';

const ROADMAP = `# Roadmap

## Now: Foundation

| Issue | What | Why now |
| --- | --- | --- |
| [#133](https://github.com/o/r/issues/133) | Vue 3 migration | Settings |

## Next: Smarter loop

This phase makes each project close the loop by itself.
It needs [#136](https://github.com/o/r/issues/136) first.

| Issue                                                   | What                         | Idea from OpenChamber |
| ------------------------------------------------------- | ---------------------------- | --------------------- |
| [#154](https://github.com/o/r/issues/154)               | Review the **changes**, after #136 | Yes                   |
| [#112](https://github.com/o/r/issues/112), [#113](https://github.com/o/r/issues/113), [#112](https://github.com/o/r/issues/112) | Sign in with \`OAuth\` |  |

## Later: More agents

| Issue | What | Idea from OpenChamber |
| --- | --- | --- |
| [#180](https://github.com/o/r/issues/180) | The Agent tab | Yes |

## Not planned

- Voice dictation.
`;

describe('parseRoadmap', () => {
  it('reads the phases asked for, with their intro and their rows', () => {
    const phases = parseRoadmap(ROADMAP, ['Next', 'Later']);

    assert.deepEqual(phases, [
      {
        id: 'next',
        name: 'Next',
        title: 'Smarter loop',
        intro: 'This phase makes each project close the loop by itself. It needs #136 first.',
        rows: [
          { issues: [154], what: 'Review the changes, after #136', idea: 'Yes' },
          { issues: [112, 113], what: 'Sign in with OAuth', idea: '' },
        ],
      },
      { id: 'later', name: 'Later', title: 'More agents', intro: '', rows: [{ issues: [180], what: 'The Agent tab', idea: 'Yes' }] },
    ]);
  });

  itParam(
    'fails when ${value.label}',
    [
      {
        label: 'a phase is missing',
        markdown: ROADMAP.replace('## Later: More agents', '## Afterwards: More agents'),
        error: /no phase Later/,
      },
      {
        label: 'a phase has no table',
        markdown: '## Next: A\n\nText only.\n\n## Later: B\n\n| Issue | What |\n| - | - |\n| #1 | A |\n',
        error: /"## Next: A": the phase has no table/,
      },
      {
        label: 'the What column is gone',
        markdown: ROADMAP.replace(/\| What +\| Idea/, '| Summary | Idea'),
        error: /the columns Issue and What/,
      },
      {
        label: 'a row names no issue',
        markdown: ROADMAP.replace('[#180](https://github.com/o/r/issues/180)', 'Soon'),
        error: /names no issue/,
      },
    ],
    ({ markdown, error }) => {
      const act = () => parseRoadmap(markdown, ['Next', 'Later']);

      assert.throws(act, error);
    },
  );
});

describe('toPlainText', () => {
  it('keeps the text of links and drops the bold and the backticks', () => {
    const text = toPlainText('See [**#155**](https://x/155) and `site/`, then [the doc](a.md).');

    assert.equal(text, 'See #155 and site/, then the doc.');
  });
});

describe('listBodyImages', () => {
  it('lists the Markdown images and the img tags of a body, in their order, without duplicates', () => {
    const body = [
      '<img width="1440" alt="Mockup A: the chat" src="https://github.com/user-attachments/assets/a1" />',
      'Text ![The board](https://github.com/o/r/blob/devaim-reviews/b.png?raw=true "Board") more.',
      "<img src='https://github.com/user-attachments/assets/a1' alt='Again'>",
      '<IMG SRC="https://github.com/user-attachments/assets/c3">',
    ].join('\n');

    const images = listBodyImages(body);

    assert.deepEqual(images, [
      { src: 'https://github.com/user-attachments/assets/a1', alt: 'Mockup A: the chat' },
      { src: 'https://github.com/o/r/blob/devaim-reviews/b.png?raw=true', alt: 'The board' },
      { src: 'https://github.com/user-attachments/assets/c3', alt: '' },
    ]);
  });

  it('skips the images of code blocks and comments, and the ones not served over https', () => {
    const body = [
      '```html',
      '<img src="https://example.com/in-code.png">',
      '```',
      '<!-- ![old](https://example.com/old.png) -->',
      '![local](images/local.png) ![plain](http://example.com/plain.png)',
    ].join('\n');

    const images = listBodyImages(body);

    assert.deepEqual(images, []);
  });
});
