import { buildPill, h, setText } from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import { fetchModels } from '#renderer/shared/model-catalog.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import type { SettingsContext } from './settings-context.ts';

export function buildProviderSwitch(
  context: SettingsContext,
  { providerId, label, errorArea, onToggled }: { providerId: string; label: Text | string; errorArea: HTMLElement; onToggled(): void },
): HTMLInputElement {
  const focusKey = `provider-switch-${providerId}`;
  return h('input', {
    class: 'switch',
    type: 'checkbox',
    role: 'switch',
    checked: isProviderOn(context, providerId),
    'aria-label': text('settings.providers.useProvider', { provider: label }),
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
        setText(errorArea, formatError(error));
        errorArea.hidden = false;
      }
    },
  });
}

export function isProviderOn(context: SettingsContext, providerId: string): boolean {
  return !context.getSettings().disabledProviderIds.includes(providerId);
}

export function buildOffPill(): HTMLSpanElement {
  return buildPill(text('settings.providers.off'), 'neutral');
}
