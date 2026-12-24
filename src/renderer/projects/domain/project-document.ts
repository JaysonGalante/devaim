import { describeError } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';

// The text of a document that is not in its file yet, with what the file held when the user started from it.
export interface UnsavedText {
  readonly markdown: string;
  // Null for a file that did not exist.
  readonly base: string | null;
}

// The last thing that happened to a document whose text is all in its file.
export type DocumentNews = 'saved' | 'updated-by-agent' | 'agent-version-loaded';

export function hasUnsavedText({ markdown, base }: UnsavedText): boolean {
  return markdown !== (base ?? '');
}

// What the agent wrote in the file while the user has a text to save there: the user chooses between the two. Null when
// the save replaces nothing new: the file holds what the user started from, the text of the user already, or is gone.
export function findAgentVersion(inFile: string | null | undefined, unsaved: UnsavedText): string | null {
  if (inFile === undefined || !hasUnsavedText(unsaved)) return null;
  return inFile === unsaved.base || inFile === unsaved.markdown ? null : inFile;
}

// How the document goes, in the bar on top of it.
export function describeDocumentStatus({
  isReady,
  readError,
  saveError,
  isUnsaved,
  news,
}: {
  isReady: boolean;
  readError: unknown;
  saveError: unknown;
  isUnsaved: boolean;
  news: DocumentNews;
}): Text {
  if (saveError !== null) return text('shared.markdown.saveFailed', { error: describeError(saveError) });
  if (isReady && isUnsaved) return text('shared.markdown.unsaved');
  if (readError !== null) return text('shared.markdown.openFailed', { error: describeError(readError) });
  if (!isReady) return text('shared.markdown.loading');
  return text(NEWS_TEXTS[news]);
}

const NEWS_TEXTS = {
  saved: 'shared.markdown.saved',
  'updated-by-agent': 'shared.markdown.updatedByAgent',
  'agent-version-loaded': 'shared.markdown.agentVersionLoaded',
} as const satisfies Record<DocumentNews, string>;
