import type { Settings, SettingsChanges } from '#shared/contract';
import type { SettingsStore, WindowTheme } from './ports.ts';

export function updateSettings(
  { settings, windowTheme }: { settings: SettingsStore; windowTheme: WindowTheme },
  changes: SettingsChanges,
): Settings {
  const updatedSettings = settings.update(changes);
  if (changes.theme) windowTheme.apply(updatedSettings.theme);
  return updatedSettings;
}
