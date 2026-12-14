import { type BrowserWindow, Notification } from 'electron';
import type { AppNotification } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import type { DesktopNotifier } from '../application/ports.ts';

export function createDesktopNotifier({
  window,
  fetchLanguage,
  onOpen,
}: {
  window: BrowserWindow;
  fetchLanguage: () => Language;
  onOpen: (notification: AppNotification) => void;
}): DesktopNotifier {
  const shownNotifications = new Set<Notification>();
  const isWindowFocused = () => !window.isDestroyed() && window.isFocused();
  return {
    isWindowFocused,
    show(notification) {
      if (isWindowFocused() || !Notification.isSupported()) return;
      const renderText = createTextRenderer(fetchLanguage());
      const desktopNotification = new Notification({ title: renderText(notification.title), body: renderText(notification.body) });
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
