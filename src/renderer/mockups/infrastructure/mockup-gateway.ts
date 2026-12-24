import { type DevaimApi, pickDevaimMethods } from '#shared/contract';
import { MOCKUP_METHODS, type MockupGateway } from '../application/ports.ts';

export function createMockupGateway(devaim: DevaimApi = window.devaim): MockupGateway {
  return pickDevaimMethods(devaim, MOCKUP_METHODS);
}
