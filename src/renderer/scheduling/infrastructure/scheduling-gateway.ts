import { type DevaimApi, pickDevaimMethods } from '#shared/contract';
import { SCHEDULING_METHODS, type SchedulingGateway } from '../application/ports.ts';

export function createSchedulingGateway(devaim: DevaimApi = window.devaim): SchedulingGateway {
  return pickDevaimMethods(devaim, SCHEDULING_METHODS);
}
