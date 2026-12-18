import { type DevaimApi, pickDevaimMethods } from '#shared/contract';
import { MEMORY_METHODS, type MemoryGateway } from '../application/ports.ts';

export function createMemoryGateway(devaim: DevaimApi = window.devaim): MemoryGateway {
  return pickDevaimMethods(devaim, MEMORY_METHODS);
}
