import { type BrowserWindow, Notification } from 'electron';
import type { AppNotification } from '../../../shared/contract/notifications.ts';
import type { TranslatableText } from '../../../shared/errors.ts';
import type { DesktopNotifier } from '../application/ports.ts';

export function createDesktopNotifier({
  window,
  translateText,
  onOpen,
}: {
  window: BrowserWindow;
  translateText: (text: TranslatableText) => string;
  onOpen: (notification: AppNotification) => void;
}): DesktopNotifier {
  const shownNotifications = new Set<Notification>();
  const isWindowFocused = () => !window.isDestroyed() && window.isFocused();
  return {
    isWindowFocused,
    show(notification) {
      if (isWindowFocused() || !Notification.isSupported()) return;
      const desktopNotification = new Notification({ title: translateText(notification.title), body: translateText(notification.body) });
      desktopNotification.on('close', () => shownNotifications.delete(desktopNotification));
      desktopNotification.on('click', () => {
        shownNotifications.delete(desktopNotification);
        if (window.isDestroyed()) return;
        window.show();
        window.focus();
        onOpen(notification);
      });
      shownNotifications.add(desktopNotification);
      desktopNotification.show();
    },
  };
}
