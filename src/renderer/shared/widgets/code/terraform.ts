import type { StreamParser, StringStream } from '@codemirror/language';

// A file of Terraform, or of another tool with the same language, HCL. CodeMirror has no grammar for it.
//
// What is open around the next character, the innermost last: a text in quotes, one between two markers such as <<EOF, a
// value in a text, as in "${var.name}", or braces.
type Opened = { readonly kind: 'quotes' | 'value' | 'braces' | 'comment' } | { readonly kind: 'markers'; readonly end: string };

interface TerraformState {
  opened: Opened[];
}

const WORD = /^[\p{L}_][\p{L}\p{N}_-]*/u;
const KEYWORD = /^(?:for|in|if|else|endif|endfor)$/;
const LITERAL = /^(?:true|false|null)$/;
const TYPE = /^(?:string|number|bool|any)$/;
// What follows the first word of a block, as in `resource "aws_s3_bucket" "themes" {`.
const BLOCK_REST = /^(?:\s+(?:"[^"]*"|[\w-]+))*\s*\{/;
const VALUE_START = /^[$%]\{~?/;
// Text up to the next value or quote. A doubled sign, as in $${name}, is text.
const QUOTED_TEXT = /^(?:\\.|\$\$\{|%%\{|[$%](?!\{)|[^"\\$%])+/;
const MARKED_TEXT = /^(?:\$\$\{|%%\{|[$%](?!\{)|[^$%])+/;

export const terraform: StreamParser<TerraformState> = {
  name: 'terraform',
  startState: () => ({ opened: [] }),
  languageData: { commentTokens: { line: '#', block: { open: '/*', close: '*/' } } },
  token(stream, state) {
    // A text in quotes ends with its line, even when its last quote is missing.
    if (stream.sol() && state.opened.at(-1)?.kind === 'quotes') state.opened.pop();
    const around = state.opened.at(-1);
    switch (around?.kind) {
      case 'comment':
        return readComment(stream, state);
      case 'quotes':
        return readQuotedText(stream, state);
      case 'markers':
        return readMarkedText(stream, state, around.end);
      default:
        return readCode(stream, state);
    }
  },
};

function readComment(stream: StringStream, state: TerraformState): string {
  if (stream.match(/^.*?\*\//)) state.opened.pop();
  else stream.skipToEnd();
  return 'comment';
}

function readQuotedText(stream: StringStream, state: TerraformState): string {
  if (stream.match(VALUE_START)) return open(state, { kind: 'value' }, 'punctuation');
  if (stream.match(QUOTED_TEXT)) return 'string';
  if (stream.next() === '"') state.opened.pop();
  return 'string';
}

function readMarkedText(stream: StringStream, state: TerraformState, end: string): string {
  if (stream.sol() && stream.string.trim() === end) {
    stream.skipToEnd();
    state.opened.pop();
  } else if (stream.match(VALUE_START)) return open(state, { kind: 'value' }, 'punctuation');
  else if (!stream.match(MARKED_TEXT)) stream.next();
  return 'string';
}

function readCode(stream: StringStream, state: TerraformState): string | null {
  if (stream.eatSpace()) return null;
  if (stream.match(/^(?:#|\/\/).*/)) return 'comment';
  if (stream.match('/*')) return open(state, { kind: 'comment' }, 'comment');
  if (stream.match('"')) return open(state, { kind: 'quotes' }, 'string');
  const marker = stream.match(/^<<-?([\p{L}_][\p{L}\p{N}_-]*)/u);
  if (marker && marker !== true) return open(state, { kind: 'markers', end: marker[1] ?? '' }, 'string');
  if (stream.match(/^\d+(?:\.\d+)?(?:e[+-]?\d+)?/i)) return 'number';
  if (stream.match(WORD)) return nameWord(stream);
  if (stream.match('{')) return open(state, { kind: 'braces' }, 'punctuation');
  if (stream.match(/^~?\}/)) {
    state.opened.pop();
    return 'punctuation';
  }
  if (stream.match(/^(?:=>|[=!<>]=|&&|\|\||\.\.\.|[=!<>?:+\-*/%])/)) return 'operator';
  stream.next();
  return 'punctuation';
}

function open(state: TerraformState, opened: Opened, name: string): string {
  state.opened.push(opened);
  return name;
}

// The kind of a word, from what is around it on its line.
function nameWord(stream: StringStream): string {
  const word = stream.current();
  const before = stream.string.slice(0, stream.start);
  const after = stream.string.slice(stream.pos);
  if (before.endsWith('.')) return 'propertyName';
  if (KEYWORD.test(word)) return 'keyword';
  if (LITERAL.test(word)) return 'atom';
  if (before.trim() === '' && BLOCK_REST.test(after)) return 'keyword';
  if (/^\s*=(?![=>])/.test(after)) return 'propertyName';
  if (after.startsWith('(')) return 'variableName.function';
  return TYPE.test(word) ? 'typeName' : 'variableName';
}
