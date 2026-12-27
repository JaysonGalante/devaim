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
    default:
      return text('conversations.permission.other', { action });
  }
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
