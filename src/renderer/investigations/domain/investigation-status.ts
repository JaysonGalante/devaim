import { type StatusFile, toStatusObjects, toStatusText } from '#shared/status-file.ts';

// What the agent says of its investigation, in investigation-status.json.
export interface InvestigationStatus {
  // How sure the agent is of the root cause, from 0 to 100. Null until it rates it.
  readonly confidence: number | null;
  readonly confidenceReason: string;
  readonly rootCause: string;
  readonly fixes: readonly InvestigationFix[];
  readonly updatedAt: string | null;
}

export interface InvestigationFix {
  // Tells the fix from the others, even when the agent gives the same id to two of them.
  readonly key: string;
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly effort: string;
  readonly risk: string;
  // In Markdown.
  readonly details: string;
}

export function toInvestigationStatus(file: StatusFile): InvestigationStatus {
  return {
    confidence: toConfidence(file.confidence),
    confidenceReason: toStatusText(file.confidenceReason),
    rootCause: toStatusText(file.rootCause),
    fixes: toFixes(file.fixes),
    updatedAt: toDate(file.updatedAt),
  };
}

// The agent writes null, or leaves the text empty, until it rates its confidence: neither is 0.
function toConfidence(value: unknown): number | null {
  const isRated = typeof value === 'number' || (typeof value === 'string' && value.trim() !== '');
  const confidence = isRated ? Number(value) : NaN;
  return Number.isFinite(confidence) ? Math.min(100, Math.max(0, Math.round(confidence))) : null;
}

function toFixes(value: unknown): InvestigationFix[] {
  const uses = new Map<string, number>();
  return toStatusObjects(value).map((fix, index) => {
    const id = toStatusText(fix.id) || `fix-${String(index + 1)}`;
    const use = (uses.get(id) ?? 0) + 1;
    uses.set(id, use);
    return {
      key: `${id} ${String(use)}`,
      id,
      title: toStatusText(fix.title),
      summary: toStatusText(fix.summary),
      effort: toStatusText(fix.effort).toUpperCase(),
      risk: toStatusText(fix.risk).toLowerCase(),
      details: typeof fix.details === 'string' ? fix.details : '',
    };
  });
}

function toDate(value: unknown): string | null {
  const date = toStatusText(value);
  return Number.isNaN(Date.parse(date)) ? null : date;
}
