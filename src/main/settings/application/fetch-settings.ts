import type { Settings } from '#shared/contract';
import type { SettingsStore } from './ports.ts';

export function fetchSettings({ settings }: { settings: Pick<SettingsStore, 'fetch'> }): Settings {
  return settings.fetch();
}
