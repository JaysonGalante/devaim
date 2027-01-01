import type { AgentQuestion, PermissionRequest, QuestionAnswers } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';

export function describePermission({ action }: Pick<PermissionRequest, 'action'>): Text {
  switch (action) {
    case 'shell':
      return text('conversations.permission.command');
    case 'edit':
    case 'write':
      return text('conversations.permission.edit');
    case 'webfetch':
    case 'websearch':
      return text('conversations.permission.web');
    case 'external_directory':
      return text('conversations.permission.outside');
    case 'quick_prompt_read':
      return text('quickPrompts.permission');
    default:
      return text('conversations.permission.other', { action: showHiddenCharacters(action) });
  }
}

// What the user reads before they answer: a command, or what a tool gets, by its name.
export interface PermissionTarget {
  readonly name: string | null;
  readonly text: string;
}

const HIDDEN_CHARACTERS = /(\p{RGI_Emoji})|[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]/gv;

// The rules of OpenCode are about pieces of a command, without the script that it gets or the end of a pipe, so the whole command
// shows in their place, with the folder where it runs.
export function listPermissionTargets({ action, resources, input }: PermissionRequest): PermissionTarget[] {
  const named = (names: string[]) => names.flatMap((name) => (name in input ? [buildTarget(name, input[name])] : []));
  const pieces = resources.map((resource) => buildTarget(null, resource));
  switch (action) {
    case 'shell':
      return typeof input.command === 'string' ? [buildTarget(null, input.command), ...named(['workdir'])] : pieces;
    case 'external_directory':
      return [...pieces, ...named(['command', 'path', 'workdir'])];
    case 'edit':
    case 'write':
    case 'webfetch':
    case 'websearch':
      return pieces;
    // The tools of the MCP servers ask for all that they do at once, as "*".
    default:
      return Object.keys(input).length > 0 ? named(Object.keys(input)) : pieces;
  }
}

function buildTarget(name: string | null, value: unknown): PermissionTarget {
  const shown = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return { name: name === null ? null : showHiddenCharacters(name), text: foldEmptyLines(showHiddenCharacters(shown)) };
}

// Some characters have no shape, or turn the order of the next ones: a command would read as another one. An emoji can hold some.
export function showHiddenCharacters(value: string): string {
  return value.replace(HIDDEN_CHARACTERS, (character: string, emoji: string | undefined) =>
    emoji !== undefined || ' \n\t'.includes(character)
      ? character
      : `⟨U+${(character.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}⟩`,
  );
}

// Empty lines in a row would push the end of a command out of view.
function foldEmptyLines(value: string): string {
  return value.replace(/\n(?:[ \t]*\n){3,}/g, (lines) => `\n⟨↵ × ${String(lines.split('\n').length - 2)}⟩\n`);
}

// What the user has chosen and written for a question so far.
export interface AnswerDraft {
  // The values of the options chosen, one at most unless the question takes several.
  readonly chosen: readonly string[];
  // Whether the user answers in their own words, which only then count.
  readonly isOwn: boolean;
  readonly words: string;
}

// A question without options only takes words.
export function buildEmptyDraft({ options }: AgentQuestion): AnswerDraft {
  return { chosen: [], isOwn: options.length === 0, words: '' };
}

// The answers to send, or null while a question has none.
export function buildAnswers(questions: readonly AgentQuestion[], drafts: Readonly<Record<string, AnswerDraft>>): QuestionAnswers | null {
  const answers = questions.map(({ id }) => [id, listAnswers(drafts[id])] as const);
  return answers.every(([, values]) => values.length > 0) ? Object.fromEntries(answers) : null;
}

function listAnswers(draft: AnswerDraft | undefined): string[] {
  if (!draft) return [];
  const words = draft.isOwn ? draft.words.trim() : '';
  return [...draft.chosen, ...(words === '' ? [] : [words])];
}
