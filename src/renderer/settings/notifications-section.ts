import { buildSwitch, h, setChildren } from '#renderer/shared/dom.ts';
import { t } from '#renderer/shared/i18n.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { NOTIFICATION_KINDS, NOTIFICATION_LIMIT, type NotificationKind } from '#shared/contract';
import type { SettingsContext } from './settings-context.ts';

const KIND_TEXTS: Record<NotificationKind, { label: string; hint: string }> = {
  'scheduled-task': { label: 'Scheduled tasks', hint: 'When a scheduled run succeeds or is missed.' },
  'investigation-done': { label: 'Investigation done', hint: 'When the agent marks a bug investigation as done.' },
  'agent-done': { label: 'Agent finished', hint: 'When a project agent waits for you, while devaim is not in front.' },
  error: { label: 'Errors', hint: 'When a setup, a scheduled run or an agent fails.' },
  'update-available': { label: 'New release', hint: 'When the automatic check finds a new version of devaim.' },
};

export function createNotificationsSection(context: SettingsContext): Panel {
  const switches = h('div', { class: 'settings-cards' });
  const element = h(
    'div',
    { class: 'settings-section' },
    h('h2', { class: 'settings-section-title' }, t('Notifications')),
    h(
      'p',
      { class: 'muted' },
      t('devaim shows a system notification when its window is not in front, and keeps the last {count} notifications behind the bell.', {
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
