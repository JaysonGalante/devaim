import { type DevaimApi, pickDevaimMethods } from '#shared/contract';
import { CONFLUENCE_METHODS, type ConfluenceGateway } from '../application/ports.ts';

export function createConfluenceGateway(devaim: DevaimApi = window.devaim): ConfluenceGateway {
  return pickDevaimMethods(devaim, CONFLUENCE_METHODS);
}
