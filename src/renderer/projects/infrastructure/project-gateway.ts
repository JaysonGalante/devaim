import { type DevaimApi, pickDevaimMethods } from '#shared/contract';
import { PROJECT_METHODS, type ProjectGateway } from '../application/ports.ts';

export function createProjectGateway(devaim: DevaimApi = window.devaim): ProjectGateway {
  return pickDevaimMethods(devaim, PROJECT_METHODS);
}
