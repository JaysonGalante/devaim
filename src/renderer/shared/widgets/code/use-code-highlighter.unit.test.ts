import { LanguageDescription, LanguageSupport, StreamLanguage } from '@codemirror/language';
import { describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef } from 'vue';
import { terraform } from './terraform.ts';
import { type CodeHighlighting, useCodeHighlighter } from './use-code-highlighter.ts';

function follow(path: () => string | undefined): CodeHighlighting {
  const highlighting = effectScope().run(() => useCodeHighlighter(path));
  if (!highlighting) throw new Error('The scope runs once.');
  return highlighting;
}

const readFirstKind = ({ highlight }: CodeHighlighting, code: string) => highlight.value?.(code)[0]?.[0]?.key;

describe('the highlight of a file', () => {
  it('names the language at once, and highlights once its grammar is loaded', async () => {
    const highlighting = follow(() => 'theme.go');
    const atFirst = { name: highlighting.languageName.value, highlight: highlighting.highlight.value };

    await vi.waitFor(() => {
      expect(highlighting.highlight.value).not.toBeNull();
    });

    expect({ atFirst, kind: readFirstKind(highlighting, 'package main') }).toEqual({
      atFirst: { name: 'Go', highlight: null },
      kind: 'keyword',
    });
  });

  it('is ready from the start for the next file in the same language', async () => {
    const first = follow(() => 'one.rs');
    await vi.waitFor(() => {
      expect(first.highlight.value).not.toBeNull();
    });

    const second = follow(() => 'two.rs');

    expect(readFirstKind(second, 'fn main() {}')).toBe('keyword');
  });

  it('is none without a file, and for a file whose language devaim does not know', () => {
    const highlightings = [follow(() => undefined), follow(() => 'LICENSE')];

    expect(highlightings.map(({ languageName, highlight }) => [languageName.value, highlight.value])).toEqual([
      [null, null],
      [null, null],
    ]);
  });

  it('follows the file, and leaves out a grammar that comes after the user went to another file', async () => {
    const slow = Promise.withResolvers<LanguageSupport>();
    vi.spyOn(LanguageDescription.prototype, 'load').mockReturnValueOnce(slow.promise);
    const path = shallowRef('slow.java');
    const highlighting = follow(() => path.value);

    path.value = 'theme.py';
    await nextTick();
    await vi.waitFor(() => {
      expect(highlighting.highlight.value).not.toBeNull();
    });
    slow.resolve(new LanguageSupport(StreamLanguage.define(terraform)));
    await new Promise((resolve) => setTimeout(resolve));

    expect({ name: highlighting.languageName.value, kind: readFirstKind(highlighting, 'def') }).toEqual({
      name: 'Python',
      kind: 'keyword',
    });
  });
});
