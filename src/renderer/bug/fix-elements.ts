import type { InvestigationFix } from '#renderer/shared/agent-status.ts';
import { type Tone, buildButton, buildPill } from '#renderer/shared/dom.ts';
import { capitalize } from '#renderer/shared/format.ts';
import { type MessageKey, type Text, text } from '#shared/i18n/text.ts';

const RISK_TONES: Record<string, Tone> = { low: 'success', medium: 'warning', high: 'danger' };
const RISK_LABELS: Record<string, MessageKey> = { low: 'bug.fix.lowRisk', medium: 'bug.fix.mediumRisk', high: 'bug.fix.highRisk' };

export function buildFixPills(fix: InvestigationFix): Array<HTMLSpanElement | null> {
  return [
    fix.effort ? buildPill(text('bug.fix.effort', { effort: fix.effort })) : null,
    fix.risk ? buildPill(describeRisk(fix.risk), RISK_TONES[fix.risk] ?? 'neutral') : null,
  ];
}

export function buildImplementButton({
  isChosen,
  onClick,
  focusKey,
}: {
  isChosen: boolean;
  onClick(): void;
  focusKey?: string;
}): HTMLButtonElement {
  return buildButton(isChosen ? text('bug.fix.sendAgain') : text('bug.fix.implement'), onClick, {
    variant: isChosen ? 'quiet' : 'primary',
    size: 'regular',
    focusKey,
  });
}

function describeRisk(risk: string): Text {
  const label = RISK_LABELS[risk];
  return label ? text(label) : text('bug.fix.otherRisk', { risk: capitalize(risk) });
}
