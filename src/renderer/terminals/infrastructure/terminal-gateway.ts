import { type DevaimApi, pickDevaimMethods } from '#shared/contract';
import { TERMINAL_METHODS, type TerminalGateway } from '../application/ports.ts';

export function createTerminalGateway(devaim: DevaimApi = window.devaim): TerminalGateway {
  return pickDevaimMethods(devaim, TERMINAL_METHODS);
}
