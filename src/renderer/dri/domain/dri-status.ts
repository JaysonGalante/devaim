import { type StatusFile, createStatusKeys, toStatusDate, toStatusObjects, toStatusText } from '#shared/status-file.ts';

// What the agent says of the feature that the user owns, in dri-status.json.
export interface DriStatus {
  readonly summary: string;
  readonly specs: readonly Spec[];
  readonly questions: readonly Question[];
  readonly updatedAt: string | null;
}

export interface Spec {
  // Tells the spec from the others, even when the agent gives the same title to two of them.
  readonly key: string;
  readonly title: string;
  readonly status: SpecStatus;
  // Where it is specified: a page title or a link.
  readonly source: string;
}

export type SpecStatus = 'filled' | 'partial' | 'missing';

export interface Question {
  readonly key: string;
  readonly question: string;
  // Who can answer it.
  readonly owner: string;
  readonly isAnswered: boolean;
  readonly answer: string;
}

export function toDriStatus(file: StatusFile): DriStatus {
  return {
    summary: toStatusText(file.summary),
    specs: toSpecs(file.specs),
    questions: toQuestions(file.questions),
    updatedAt: toStatusDate(file.updatedAt),
  };
}

function toSpecs(value: unknown): Spec[] {
  const toKey = createStatusKeys();
  return toStatusObjects(value).map((spec) => {
    const title = toStatusText(spec.title);
    return { key: toKey(title), title, status: toSpecStatus(spec.status), source: toStatusText(spec.source) };
  });
}

function toSpecStatus(value: unknown): SpecStatus {
  return value === 'filled' || value === 'partial' ? value : 'missing';
}

function toQuestions(value: unknown): Question[] {
  const toKey = createStatusKeys();
  return toStatusObjects(value).map(({ question: words, owner, status, answer }) => {
    const question = toStatusText(words);
    return {
      key: toKey(question),
      question,
      owner: toStatusText(owner),
      isAnswered: status === 'answered',
      answer: toStatusText(answer),
    };
  });
}
