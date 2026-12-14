import type { InvestigationFix } from '#renderer/shared/agent-status.ts';
import { type Tone, buildButton, buildPill } from '#renderer/shared/dom.ts';
import { capitalize } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';

const RISK_TONES: Record<string, Tone> = { low: 'success', medium: 'warning', high: 'danger' };

export function buildFixPills(fix: InvestigationFix): Array<HTMLSpanElement | null> {
  return [
    fix.effort ? buildPill(t('Effort {effort}', { effort: fix.effort })) : null,
    fix.risk ? buildPill(t(`${capitalize(fix.risk)} risk`), RISK_TONES[fix.risk] ?? 'neutral') : null,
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
  return buildButton(isChosen ? t('Send to the agent again') : t('Implement this fix'), onClick, {
    variant: isChosen ? 'quiet' : 'primary',
    size: 'regular',
    focusKey,
  });
}
