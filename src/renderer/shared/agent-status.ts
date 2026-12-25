import { type Text, text } from '#shared/i18n/text.ts';
import { type StatusFile, toStatusObjects, toStatusText } from '#shared/status-file.ts';
import { watchDevaimFile } from './devaim-file-feed.ts';

export type SpecStatus = 'filled' | 'partial' | 'missing';

export interface DriStatus {
  summary: string;
  specs: Array<{ title: string; status: SpecStatus; source: string }>;
  questions: Array<{ question: string; owner: string; status: 'open' | 'answered'; answer: string }>;
  updatedAt: string | null;
}

const SPEC_STATUSES: SpecStatus[] = ['filled', 'partial', 'missing'];

export function watchAgentStatus<Status>(
  projectId: string,
  fileName: string,
  parse: (content: string) => Status,
  onStatus: (update: { status: Status | null; isUpdating: boolean }) => void,
): () => void {
  let lastStatus: Status | null = null;
  return watchDevaimFile(projectId, fileName, (content) => {
    if (content === null) {
      lastStatus = null;
      onStatus({ status: null, isUpdating: false });
      return;
    }
    try {
      lastStatus = parse(content);
      onStatus({ status: lastStatus, isUpdating: false });
    } catch {
      onStatus({ status: lastStatus, isUpdating: true });
    }
  });
}

export function describeSpecTitle(spec: DriStatus['specs'][number]): Text | string {
  return spec.title || text('shared.agentStatus.untitledSpec');
}

export function parseDriStatus(content: string): DriStatus {
  const status = JSON.parse(content) as StatusFile;
  return {
    summary: toStatusText(status.summary),
    specs: toStatusObjects(status.specs).map((spec) => ({
      title: toStatusText(spec.title),
      status: SPEC_STATUSES.includes(spec.status as SpecStatus) ? (spec.status as SpecStatus) : 'missing',
      source: toStatusText(spec.source),
    })),
    questions: toStatusObjects(status.questions).map((question) => ({
      question: toStatusText(question.question),
      owner: toStatusText(question.owner),
      status: question.status === 'answered' ? 'answered' : 'open',
      answer: toStatusText(question.answer),
    })),
    updatedAt: toStatusText(status.updatedAt) || null,
  };
}
