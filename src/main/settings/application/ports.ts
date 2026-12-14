import type { SecretName, Settings, SettingsChanges, Theme } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';

export interface SettingsStore {
  fetch(): Settings;
  fetchAppLanguage(): Language;
  fetchTheme(): Theme;
  fetchSecret(name: SecretName): string | null;
  update(changes: SettingsChanges): Settings;
  fetchProviderKeys(): Record<string, string>;
  saveProviderKey(providerId: string, key: string): void;
  deleteProviderKey(providerId: string): void;
  saveDisabledProviderIds(providerIds: string[]): void;
}

export interface WindowTheme {
  apply(theme: Theme): void;
}
