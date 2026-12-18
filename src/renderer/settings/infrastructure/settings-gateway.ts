import { type DevaimApi, pickDevaimMethods } from '#shared/contract';
import { SETTINGS_METHODS, type SettingsGateway } from '../application/ports.ts';

export function createSettingsGateway(devaim: DevaimApi = window.devaim): SettingsGateway {
  return pickDevaimMethods(devaim, SETTINGS_METHODS);
}
