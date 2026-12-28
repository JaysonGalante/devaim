import type { Language, LanguageSupport } from '@codemirror/language';
import { type Tag, highlightCode, tagHighlighter, tags } from '@lezer/highlight';
import { CODE_VIEWER_TOKEN_KEYS, type CodeViewerTokenKey } from '#shared/contract';

// A piece of a line, with the kind of word that it is. Null for plain text, such as a space.
export interface CodeToken {
  readonly text: string;
  readonly key: CodeViewerTokenKey | null;
}

export type HighlightedLine = readonly CodeToken[];

// Gives the tokens of each line of a code. Those of a line, together, are the line.
export type CodeHighlighter = (code: string) => readonly HighlightedLine[];

// A line of more than 5,000 characters is not written by hand, such as in a minified file: its tokens would take long to read, and
// be thousands of elements in the page. The search starts at each line only: from each character, it would take seconds.
const LONG_LINE = /^[^\n]{5001,}/gm;
// Some grammars never end on a character that ends a line for a regular expression, such as the \r of a file from Windows.
const OTHER_LINE_ENDS = /[\r\u2028\u2029]/g;
const FIRST_HALF_OF_A_CHARACTER = /[\uD800-\uDBFF]$/;

// What the grammars call each kind. A tag also stands for those under it, such as `keyword` for `controlKeyword`, unless
// another kind has them.
const TAGS: Readonly<Record<CodeViewerTokenKey, readonly Tag[]>> = {
  keyword: [tags.keyword, tags.heading],
  string: [tags.string, tags.url, tags.monospace, tags.inserted],
  number: [tags.number, tags.unit],
  comment: [tags.comment, tags.quote],
  function: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.macroName, tags.standard(tags.variableName)],
  type: [tags.typeName, tags.className, tags.namespace],
  variable: [tags.name],
  property: [tags.propertyName],
  operator: [tags.operator],
  punctuation: [tags.punctuation],
  tag: [tags.tagName, tags.deleted],
  attribute: [tags.attributeName],
  constant: [tags.literal, tags.bool, tags.null, tags.atom, tags.constant(tags.variableName)],
  regexp: [tags.regexp],
  meta: [tags.meta],
};

const HIGHLIGHTER = tagHighlighter(CODE_VIEWER_TOKEN_KEYS.flatMap((key) => TAGS[key].map((tag) => ({ tag, class: key }))));

export function createCodeHighlighter({ language }: LanguageSupport): CodeHighlighter {
  return (code) => {
    try {
      return readTokens(code, language);
    } catch (error) {
      // A few grammars fail on a code that they do not foresee. The code matters more than its colors: it shows as plain text.
      console.warn(`The grammar of ${language.name} cannot read a code.`, error);
      return code.split('\n').map((text) => [{ text, key: null }]);
    }
  };
}

function readTokens(code: string, language: Language): HighlightedLine[] {
  const lines: CodeToken[][] = [[]];
  const addText = (text: string, classes: string) => {
    addToken(lines.at(-1) ?? [], { text, key: findInnermostKey(classes) });
  };
  highlightCode(code, language.parser.parse(prepareForGrammar(code)), HIGHLIGHTER, addText, () => lines.push([]));
  return lines;
}

// The code for the grammar, with spaces in place of what it cannot read. Each character keeps its place, for the tokens.
function prepareForGrammar(code: string): string {
  return code.replace(OTHER_LINE_ENDS, ' ').replace(LONG_LINE, (line) => ' '.repeat(line.length));
}

// Two words of the same kind side by side, such as two brackets, are one token: each one is an element in the page. So are the two
// halves of a character, such as an emoji, that a grammar cuts: alone, neither of them shows.
function addToken(line: CodeToken[], token: CodeToken): void {
  const last = line.at(-1);
  if (last && (last.key === token.key || FIRST_HALF_OF_A_CHARACTER.test(last.text)))
    line[line.length - 1] = { text: `${last.text}${token.text}`, key: last.key };
  else line.push(token);
}

export function joinTokens(line: HighlightedLine): string {
  return line.map(({ text }) => text).join('');
}

// Lezer gives a word in another one the kinds of both, the innermost last.
function findInnermostKey(classes: string): CodeViewerTokenKey | null {
  const innermost = classes.split(' ').at(-1);
  return CODE_VIEWER_TOKEN_KEYS.find((key) => key === innermost) ?? null;
}
