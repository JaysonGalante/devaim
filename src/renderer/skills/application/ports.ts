import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

export const SKILL_METHODS = [
  'listCoreSkills',
  'addCoreSkill',
  'removeCoreSkill',
  'setCoreSkillEnabled',
  'syncCoreSkills',
  'onCoreSkillsSynced',
] as const;

export type SkillGateway = Pick<DevaimApi, (typeof SKILL_METHODS)[number]>;

export const SKILL_GATEWAY: InjectionKey<SkillGateway> = Symbol('SkillGateway');
