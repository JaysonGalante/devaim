import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

export const TERMINAL_METHODS = [
  'startTerminal',
  'stopTerminal',
  'sendToAgent',
  'writeTerminal',
  'resizeTerminal',
  'onTerminalData',
  'onTerminalExit',
] as const;

export type TerminalGateway = Pick<DevaimApi, (typeof TERMINAL_METHODS)[number]>;

export const TERMINAL_GATEWAY: InjectionKey<TerminalGateway> = Symbol('TerminalGateway');
