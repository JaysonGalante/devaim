import type { Settings, SettingsChanges } from '#shared/contract';

export interface SettingsContext {
  getSettings(): Settings;
  applySettings(settings: Settings): void;
  saveSettings(changes: SettingsChanges): Promise<Settings>;
  refreshSettings(): Promise<Settings>;
  setProviderEnabled(providerId: string, isEnabled: boolean): Promise<Settings>;
  openSection(sectionId: string): void;
}
