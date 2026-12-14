import { buildPill, h } from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import { fetchModels } from '#renderer/shared/model-catalog.ts';
import type { SettingsContext } from './settings-context.ts';

export function buildProviderSwitch(
  context: SettingsContext,
  { providerId, label, errorArea, onToggled }: { providerId: string; label: string; errorArea: HTMLElement; onToggled(): void },
): HTMLInputElement {
  const focusKey = `provider-switch-${providerId}`;
  return h('input', {
    class: 'switch',
    type: 'checkbox',
    role: 'switch',
    checked: isProviderOn(context, providerId),
    'aria-label': t('settings.providers.useProvider', { provider: label }),
    'data-focus-key': focusKey,
    onChange: async (event: Event) => {
      const toggle = event.target as HTMLInputElement;
      toggle.disabled = true;
      errorArea.hidden = true;
      try {
        await context.setProviderEnabled(providerId, toggle.checked);
        onToggled();
        document.querySelector<HTMLElement>(`[data-focus-key="${focusKey}"]`)?.focus();
        fetchModels({ refresh: true }).catch(() => {});
      } catch (error) {
        toggle.checked = !toggle.checked;
        toggle.disabled = false;
        toggle.focus();
        errorArea.textContent = formatError(error);
        errorArea.hidden = false;
      }
    },
  });
}

export function isProviderOn(context: SettingsContext, providerId: string): boolean {
  return !context.getSettings().disabledProviderIds.includes(providerId);
}

export function buildOffPill(): HTMLSpanElement {
  return buildPill(t('settings.providers.off'), 'neutral');
}
