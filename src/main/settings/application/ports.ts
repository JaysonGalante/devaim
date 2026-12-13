import type { SecretName, Settings, SettingsChanges } from '../../../shared/contract/settings.ts';
import type { Language } from '../../../shared/i18n/translate.ts';

export interface SettingsStore {
  fetch(): Settings;
  fetchAppLanguage(): Language;
  fetchSecret(name: SecretName): string | null;
  update(changes: SettingsChanges): Settings;
  fetchProviderKeys(): Record<string, string>;
  saveProviderKey(providerId: string, key: string): void;
  deleteProviderKey(providerId: string): void;
}
