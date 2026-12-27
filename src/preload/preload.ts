import { contextBridge, ipcRenderer } from 'electron';
import {
  APP_LANGUAGE_CHANNEL,
  type DevaimApi,
  EVENT_NAMES,
  INVOKE_METHODS,
  type InvokeAnswer,
  SEND_METHODS,
  buildEventSubscriberName,
} from '#shared/contract';

// What the preload gives the window. In the window, only the adapter of each context reads it: the window reaches the
// main process through their ports.
declare global {
  interface Window {
    devaim: DevaimApi;
  }
}

const api: Record<string, unknown> = {
  appLanguage: ipcRenderer.sendSync(APP_LANGUAGE_CHANNEL),
  platform: process.platform,
};

for (const method of INVOKE_METHODS) {
  api[method] = (...args: unknown[]) => invoke(method, args);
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

async function invoke(method: string, args: unknown[]): Promise<unknown> {
  const answer = (await ipcRenderer.invoke(method, args)) as InvokeAnswer;
  if ('error' in answer) throw new Error(answer.error);
  return answer.value;
}
