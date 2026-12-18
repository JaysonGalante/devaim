import { type DevaimApi, pickDevaimMethods } from '#shared/contract';
import { UPDATE_METHODS, type UpdateGateway } from '../application/ports.ts';

export function createUpdateGateway(devaim: DevaimApi = window.devaim): UpdateGateway {
  return pickDevaimMethods(devaim, UPDATE_METHODS);
}
