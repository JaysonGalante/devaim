import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

// The terminals keep no data: starting a terminal, stopping it, writing to it, resizing it and sending a message to the
// agent go to the gateway itself, and their output and their exit stay subscriptions of the port. Starting the terminal
// of an agent or of a review changes agents data: agents gives the function that starts it (startTerminal()).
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
