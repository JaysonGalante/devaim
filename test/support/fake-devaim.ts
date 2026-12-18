import { type Mock, vi } from 'vitest';
import {
  type DevaimEvents,
  EVENT_NAMES,
  type EventApi,
  INVOKE_METHODS,
  type InvokeApi,
  SEND_METHODS,
  type SendApi,
  buildEventSubscriberName,
} from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';

type Calls = InvokeApi & SendApi;

// The calls are properties, not methods, so a test reads them as mocks: expect(devaim.loadApp).toHaveBeenCalled().
export type FakeDevaim = { [Method in keyof Calls]: Mock<Calls[Method]> } & EventApi & {
    appLanguage: Language;
    platform: string;
    emit<Event extends keyof DevaimEvents>(event: Event, payload: DevaimEvents[Event]): void;
    countListeners(event: keyof DevaimEvents): number;
  };

// window.devaim for the tests of the window: each call runs the function given for it, and rejects when none is given,
// so a test states every call it expects. emit() sends an event of the main process to the listeners of the window.
export function createFakeDevaim(calls: Partial<Calls> = {}): FakeDevaim {
  const listeners = new Map<keyof DevaimEvents, Set<(payload: unknown) => void>>(EVENT_NAMES.map((event) => [event, new Set()]));
  const fake: Record<string, unknown> = {
    appLanguage: 'en',
    platform: 'linux',
    emit(event: keyof DevaimEvents, payload: unknown) {
      for (const listener of [...(listeners.get(event) ?? [])]) listener(payload);
    },
    countListeners: (event: keyof DevaimEvents) => listeners.get(event)?.size ?? 0,
  };
  for (const method of INVOKE_METHODS) {
    fake[method] = vi.fn(calls[method] ?? (() => Promise.reject(new Error(`window.devaim.${method} is not faked`))));
  }
  for (const method of SEND_METHODS) {
    fake[method] = vi.fn(
      calls[method] ??
        (() => {
          throw new Error(`window.devaim.${method} is not faked`);
        }),
    );
  }
  for (const event of EVENT_NAMES) {
    fake[buildEventSubscriberName(event)] = (listener: (payload: unknown) => void) => {
      listeners.get(event)?.add(listener);
      return () => listeners.get(event)?.delete(listener);
    };
  }
  return fake as unknown as FakeDevaim;
}
