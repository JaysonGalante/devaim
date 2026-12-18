import { type DevaimApi, pickDevaimMethods } from '#shared/contract';
import { SKILL_METHODS, type SkillGateway } from '../application/ports.ts';

export function createSkillGateway(devaim: DevaimApi = window.devaim): SkillGateway {
  return pickDevaimMethods(devaim, SKILL_METHODS);
}
