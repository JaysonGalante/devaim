import { contextBridge, ipcRenderer } from 'electron';
import { APP_LANGUAGE_CHANNEL, EVENT_NAMES, INVOKE_METHODS, SEND_METHODS, buildEventSubscriberName } from '#shared/contract';

const api: Record<string, unknown> = {
  appLanguage: ipcRenderer.sendSync(APP_LANGUAGE_CHANNEL),
  platform: process.platform,
};

for (const method of INVOKE_METHODS) {
  api[method] = (...args: unknown[]) => ipcRenderer.invoke(method, args);
}
for (const method of SEND_METHODS) {
  api[method] = (...args: unknown[]) => ipcRenderer.send(method, args);
}
for (const event of EVENT_NAMES) {
  api[buildEventSubscriberName(event)] = (listener: (payload: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: unknown) => listener(payload);
    ipcRenderer.on(event, handler);
    return () => ipcRenderer.removeListener(event, handler);
  };
}

contextBridge.exposeInMainWorld('devaim', api);
