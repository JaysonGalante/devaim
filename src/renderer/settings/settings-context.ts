import type { Settings, SettingsChanges } from '../../shared/contract/settings.ts';

export interface SettingsContext {
  getSettings(): Settings;
  saveSettings(changes: SettingsChanges): Promise<Settings>;
  refreshSettings(): Promise<Settings>;
}
