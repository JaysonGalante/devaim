import { type DevaimApi, pickDevaimMethods } from '#shared/contract';
import { GIT_METHODS, type GitGateway } from '../application/ports.ts';

export function createGitGateway(devaim: DevaimApi = window.devaim): GitGateway {
  return pickDevaimMethods(devaim, GIT_METHODS);
}
