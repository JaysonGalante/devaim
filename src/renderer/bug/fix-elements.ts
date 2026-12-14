import type { InvestigationFix } from '#renderer/shared/agent-status.ts';
import { type Tone, buildButton, buildPill } from '#renderer/shared/dom.ts';
import { capitalize } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import type { MessageKey } from '#shared/i18n/translate.ts';

const RISK_TONES: Record<string, Tone> = { low: 'success', medium: 'warning', high: 'danger' };
const RISK_LABELS: Record<string, MessageKey> = { low: 'bug.fix.lowRisk', medium: 'bug.fix.mediumRisk', high: 'bug.fix.highRisk' };

export function buildFixPills(fix: InvestigationFix): Array<HTMLSpanElement | null> {
  return [
    fix.effort ? buildPill(t('bug.fix.effort', { effort: fix.effort })) : null,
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
  return buildButton(isChosen ? t('bug.fix.sendAgain') : t('bug.fix.implement'), onClick, {
    variant: isChosen ? 'quiet' : 'primary',
    size: 'regular',
    focusKey,
  });
}

function describeRisk(risk: string): string {
  const label = RISK_LABELS[risk];
  return label ? t(label) : t('bug.fix.otherRisk', { risk: capitalize(risk) });
}
