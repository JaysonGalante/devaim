import { type DevaimApi, pickDevaimMethods } from '#shared/contract';
import { DESIGN_METHODS, type DesignGateway } from '../application/ports.ts';

export function createDesignGateway(devaim: DevaimApi = window.devaim): DesignGateway {
  return pickDevaimMethods(devaim, DESIGN_METHODS);
}
