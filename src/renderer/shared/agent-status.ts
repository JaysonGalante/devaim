import { type Text, text } from '#shared/i18n/text.ts';
import { watchDevaimFile } from './devaim-file-feed.ts';

export interface InvestigationStatus {
  confidence: number | null;
  confidenceReason: string;
  rootCause: string;
  fixes: InvestigationFix[];
  updatedAt: string | null;
}

export interface InvestigationFix {
  id: string;
  title: string;
  summary: string;
  effort: string;
  risk: string;
  details: string;
}

export type SpecStatus = 'filled' | 'partial' | 'missing';

export interface DriStatus {
  summary: string;
  specs: Array<{ title: string; status: SpecStatus; source: string }>;
  questions: Array<{ question: string; owner: string; status: 'open' | 'answered'; answer: string }>;
  updatedAt: string | null;
}

type RawObject = Record<string, unknown>;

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

export function describeFixTitle(fix: InvestigationFix): Text | string {
  return fix.title || text('shared.agentStatus.untitledFix');
}

export function describeSpecTitle(spec: DriStatus['specs'][number]): Text | string {
  return spec.title || text('shared.agentStatus.untitledSpec');
}

export function parseInvestigationStatus(content: string): InvestigationStatus {
  const status = JSON.parse(content) as RawObject;
  const confidence = Number(status.confidence);
  return {
    confidence: Number.isFinite(confidence) ? Math.min(100, Math.max(0, Math.round(confidence))) : null,
    confidenceReason: toText(status.confidenceReason),
    rootCause: toText(status.rootCause),
    fixes: toObjects(status.fixes).map((fix, index) => ({
      id: toText(fix.id) || `fix-${index + 1}`,
      title: toText(fix.title),
      summary: toText(fix.summary),
      effort: toText(fix.effort).toUpperCase(),
      risk: toText(fix.risk).toLowerCase(),
      details: typeof fix.details === 'string' ? fix.details : '',
    })),
    updatedAt: toText(status.updatedAt) || null,
  };
}

export function parseDriStatus(content: string): DriStatus {
  const status = JSON.parse(content) as RawObject;
  return {
    summary: toText(status.summary),
    specs: toObjects(status.specs).map((spec) => ({
      title: toText(spec.title),
      status: SPEC_STATUSES.includes(spec.status as SpecStatus) ? (spec.status as SpecStatus) : 'missing',
      source: toText(spec.source),
    })),
    questions: toObjects(status.questions).map((question) => ({
      question: toText(question.question),
      owner: toText(question.owner),
      status: question.status === 'answered' ? 'answered' : 'open',
      answer: toText(question.answer),
    })),
    updatedAt: toText(status.updatedAt) || null,
  };
}

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return typeof value === 'string' ? value : String(value);
}

function toObjects(value: unknown): RawObject[] {
  return Array.isArray(value) ? value.filter((item): item is RawObject => Boolean(item) && typeof item === 'object') : [];
}
