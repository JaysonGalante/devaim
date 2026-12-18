import { deleteNotifications, markNotificationsRead, readNotifications } from '#renderer/notifications/index.ts';
import { buildButton, buildMutedText, h, setAttributeText, setChildren, setText } from '#renderer/shared/dom.ts';
import { formatRelativeTime } from '#renderer/shared/format.ts';
import { buildIcon } from '#renderer/shared/icons.ts';
import { placePopover } from '#renderer/shared/ui/popover.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import { type AppNotification, NOTIFICATION_LIMIT, type NotificationKind } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';

const KIND_TONES: Record<NotificationKind, string> = {
  'scheduled-task': 'accent',
  'investigation-done': 'success',
  'agent-done': 'neutral',
  error: 'danger',
  'update-available': 'accent',
};

export function createNotificationCenter({
  canOpen,
  onOpen,
}: {
  canOpen(notification: AppNotification): boolean;
  onOpen(notification: AppNotification): void;
}) {
  const data = windowData();
  let notifications: AppNotification[] = [];
  const badge = h('span', { class: 'notification-badge', 'aria-hidden': 'true', hidden: true });
  const button = h(
    'button',
    { class: 'icon-button notification-button', type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onClick: togglePanel },
    buildIcon('bell'),
    badge,
  );
  const announcer = h('span', { class: 'visually-hidden', role: 'status' });
  const clearButton = buildButton(text('notifications.center.clear'), clearAll, { variant: 'quiet' });
  const list = h('ul', { class: 'notification-list' });
  const panel = h(
    'div',
    { class: 'notification-panel', role: 'dialog', 'aria-label': text('common.notifications'), hidden: true, onKeydown: closeOnEscape },
    h(
      'div',
      { class: 'notification-panel-header' },
      h('h2', { class: 'notification-panel-title' }, text('common.notifications')),
      clearButton,
    ),
    list,
  );
  const element = h('span', { class: 'notification-center', onFocusout: closeOnFocusLeave }, button, panel, announcer);
  readNotifications(data).then((loadedNotifications) => {
    notifications = loadedNotifications;
    render();
  });
  data.notifications.onNotificationAdded((notification) => {
    notifications = [notification, ...notifications].slice(0, NOTIFICATION_LIMIT);
    setText(announcer, notification.title);
    render();
  });
  data.notifications.onNotificationOpened(onOpen);
  render();
  return { element };

  function render(): void {
    const focusedId = (document.activeElement as HTMLElement | null)?.dataset.notificationId;
    const unreadCount = notifications.filter((notification) => !notification.isRead).length;
    badge.textContent = String(unreadCount);
    badge.hidden = unreadCount === 0;
    const label = unreadCount > 0 ? text('notifications.center.unreadLabel', { count: unreadCount }) : text('common.notifications');
    setAttributeText(button, 'title', label);
    setAttributeText(button, 'aria-label', label);
    clearButton.hidden = notifications.length === 0;
    setChildren(
      list,
      notifications.length === 0
        ? h('li', {}, buildMutedText(text('notifications.center.empty')))
        : notifications.map((notification) => h('li', {}, buildItem(notification))),
    );
    if (focusedId) list.querySelector<HTMLElement>(`[data-notification-id="${focusedId}"]`)?.focus();
  }

  function buildItem(notification: AppNotification): HTMLElement {
    const isOpenable = canOpen(notification);
    return h(
      'button',
      {
        class: `notification-item${notification.isRead ? '' : ' is-unread'}`,
        type: 'button',
        'data-notification-id': notification.id,
        'aria-disabled': isOpenable ? null : 'true',
        onClick: () => {
          if (!isOpenable) return;
          closePanel();
          button.focus();
          onOpen(notification);
        },
      },
      h('span', { class: `notification-marker tone-${KIND_TONES[notification.kind]}`, 'aria-hidden': 'true' }),
      h(
        'span',
        { class: 'notification-text' },
        h(
          'span',
          { class: 'notification-title' },
          notification.isRead ? null : h('span', { class: 'visually-hidden' }, text('notifications.center.unread'), ': '),
          notification.title,
        ),
        h('span', { class: 'notification-body' }, notification.body),
        isOpenable ? null : h('span', { class: 'notification-time' }, text('notifications.center.projectDeleted')),
        h('span', { class: 'notification-time' }, formatRelativeTime(notification.createdAt)),
      ),
    );
  }

  function togglePanel(): void {
    if (!panel.hidden) return closePanel();
    render();
    panel.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    placePopover(panel, button);
    (list.querySelector<HTMLElement>('.notification-item') ?? clearButton).focus();
    document.addEventListener('pointerdown', closeOnOutsidePointer, true);
  }

  function closePanel(): void {
    if (panel.hidden) return;
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', closeOnOutsidePointer, true);
    if (notifications.some((notification) => !notification.isRead)) {
      markNotificationsRead(data)
        .then((readNotifications) => {
          notifications = readNotifications;
          render();
        })
        .catch(() => {});
    }
  }

  function closeOnOutsidePointer(event: PointerEvent): void {
    if (!element.contains(event.target as Node)) closePanel();
  }

  function closeOnFocusLeave(event: FocusEvent): void {
    if (!element.contains(event.relatedTarget as Node | null)) closePanel();
  }

  function closeOnEscape(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    closePanel();
    button.focus();
  }

  async function clearAll(): Promise<void> {
    await deleteNotifications(data);
    notifications = [];
    render();
    button.focus();
    closePanel();
  }
}
