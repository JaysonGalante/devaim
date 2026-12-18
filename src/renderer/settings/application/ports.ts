import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

export const SETTINGS_METHODS = [
  'fetchSettings',
  'updateSettings',
  'addRepository',
  'updateRepository',
  'removeRepository',
  'setDefaultRepository',
  'fetchAccounts',
  'logOutOfClaudeCode',
  'onSettingsUpdated',
] as const;

export type SettingsGateway = Pick<DevaimApi, (typeof SETTINGS_METHODS)[number]>;

export const SETTINGS_GATEWAY: InjectionKey<SettingsGateway> = Symbol('SettingsGateway');
