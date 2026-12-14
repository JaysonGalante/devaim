import { buildSwitch, h, setChildren } from '#renderer/shared/dom.ts';
import { t } from '#renderer/shared/i18n.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { NOTIFICATION_KINDS, NOTIFICATION_LIMIT, type NotificationKind } from '#shared/contract';
import type { MessageKey } from '#shared/i18n/translate.ts';
import type { SettingsContext } from './settings-context.ts';

const KIND_TEXTS: Record<NotificationKind, { label: MessageKey; hint: MessageKey }> = {
  'scheduled-task': { label: 'settings.notifications.scheduledTasks', hint: 'settings.notifications.scheduledTasksHint' },
  'investigation-done': { label: 'settings.notifications.investigationDone', hint: 'settings.notifications.investigationDoneHint' },
  'agent-done': { label: 'settings.notifications.agentDone', hint: 'settings.notifications.agentDoneHint' },
  error: { label: 'settings.notifications.errors', hint: 'settings.notifications.errorsHint' },
  'update-available': { label: 'settings.notifications.updateAvailable', hint: 'settings.notifications.updateAvailableHint' },
};

export function createNotificationsSection(context: SettingsContext): Panel {
  const switches = h('div', { class: 'settings-cards' });
  const element = h(
    'div',
    { class: 'settings-section' },
    h('h2', { class: 'settings-section-title' }, t('common.notifications')),
    h(
      'p',
      { class: 'muted' },
      t('settings.notifications.description', {
        count: NOTIFICATION_LIMIT,
      }),
    ),
    switches,
  );
  return { element, onShow: render };

  function render(): void {
    const mutedKinds = context.getSettings().mutedNotificationKinds;
    setChildren(
      switches,
      NOTIFICATION_KINDS.map((kind) =>
        buildSwitch({
          id: `notification-${kind}`,
          label: t(KIND_TEXTS[kind].label),
          hint: t(KIND_TEXTS[kind].hint),
          checked: !mutedKinds.includes(kind),
          onChange: async (isChecked: boolean) => {
            const currentKinds = context.getSettings().mutedNotificationKinds;
            await context.saveSettings({
              mutedNotificationKinds: isChecked ? currentKinds.filter((mutedKind) => mutedKind !== kind) : [...currentKinds, kind],
            });
          },
        }),
      ),
    );
  }
}
