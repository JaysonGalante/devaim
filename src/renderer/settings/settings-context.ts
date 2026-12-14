import type { Settings, SettingsChanges } from '#shared/contract';

export interface SettingsContext {
  getSettings(): Settings;
  saveSettings(changes: SettingsChanges): Promise<Settings>;
  refreshSettings(): Promise<Settings>;
  openSection(sectionId: string): void;
}
