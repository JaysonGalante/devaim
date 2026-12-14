import { readJsonFile, writeJsonFile } from '#main/shared/infrastructure/json-file.ts';
import type { SecretName } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import type { SettingsStore } from '../application/ports.ts';
import {
  SECRET_ENVIRONMENT_VARIABLES,
  SECRET_NAMES,
  type SettingsEnvironment,
  type StoredSettings,
  assertEditableSettings,
  buildEditableSettings,
  resolveAppLanguage,
  resolveTheme,
} from '../domain/settings.ts';

export interface SecretEncryption {
  isAvailable(): boolean;
  encrypt(value: string): string;
  decrypt(encrypted: string): string;
}

export function createSettingsStore({
  filePath,
  environment,
  encryption,
  platform,
}: {
  filePath: () => string;
  environment: SettingsEnvironment;
  encryption: SecretEncryption;
  platform: NodeJS.Platform;
}): SettingsStore {
  const readStored = () => readJsonFile<StoredSettings>(filePath(), {});

  const decryptOrNull = (encrypted: string) => {
    try {
      return encryption.decrypt(encrypted);
    } catch (error) {
      console.warn(`A saved secret cannot be decrypted with the system keychain: ${(error as Error).message}`);
      return null;
    }
  };

  const fetchSecret = (name: SecretName) => {
    const encrypted = readStored().secrets?.[name];
    if (encrypted) return decryptOrNull(encrypted);
    return environment.variables[SECRET_ENVIRONMENT_VARIABLES[name]] || null;
  };

  const fetch = () => {
    const stored = readStored();
    const savedSecrets = Object.fromEntries(
      SECRET_NAMES.map((name) => [name, Boolean(stored.secrets?.[name] || environment.variables[SECRET_ENVIRONMENT_VARIABLES[name]])]),
    ) as Record<SecretName, boolean>;
    return { ...buildEditableSettings(stored, environment), savedSecrets, disabledProviderIds: stored.disabledProviderIds ?? [] };
  };

  return {
    fetch,
    fetchSecret,
    fetchAppLanguage: () => resolveAppLanguage(readStored(), environment.locale),
    fetchTheme() {
      try {
        return resolveTheme(readStored());
      } catch (error) {
        console.warn(`The settings cannot be read, so devaim follows the theme of the system: ${(error as Error).message}`);
        return 'system';
      }
    },
    update({ secrets = {}, ...settingChanges }) {
      assertEditableSettings(settingChanges);
      const stored = readStored();
      writeJsonFile(filePath(), {
        ...stored,
        ...settingChanges,
        secrets: { ...stored.secrets, ...encryptSecrets(secrets, encryption, platform) },
      });
      return fetch();
    },

    fetchProviderKeys() {
      return Object.fromEntries(
        Object.entries(readStored().providerKeys ?? {}).flatMap(([providerId, encrypted]) => {
          const key = decryptOrNull(encrypted);
          return key === null ? [] : [[providerId, key]];
        }),
      );
    },

    saveProviderKey(providerId, key) {
      assertEncryptionAvailable(encryption, platform);
      const stored = readStored();
      writeJsonFile(filePath(), { ...stored, providerKeys: { ...stored.providerKeys, [providerId]: encryption.encrypt(key) } });
    },

    deleteProviderKey(providerId) {
      const stored = readStored();
      const { [providerId]: _deletedKey, ...providerKeys } = stored.providerKeys ?? {};
      writeJsonFile(filePath(), { ...stored, providerKeys });
    },

    saveDisabledProviderIds(providerIds) {
      writeJsonFile(filePath(), { ...readStored(), disabledProviderIds: providerIds });
    },
  };
}

function encryptSecrets(secrets: Partial<Record<SecretName, string>>, encryption: SecretEncryption, platform: NodeJS.Platform) {
  const entries = Object.entries(secrets).filter(([, value]) => value) as Array<[SecretName, string]>;
  if (entries.length === 0) return {};
  assertEncryptionAvailable(encryption, platform);
  return Object.fromEntries(
    entries.map(([name, value]) => {
      if (!SECRET_NAMES.includes(name)) throw new Error(`Unknown secret ${name}.`);
      return [name, encryption.encrypt(value)];
    }),
  );
}

function assertEncryptionAvailable(encryption: SecretEncryption, platform: NodeJS.Platform): void {
  if (encryption.isAvailable()) return;
  if (platform === 'linux') {
    throw new UserFacingError(
      'The system keychain is not available: secrets cannot be saved. On Linux, install and unlock GNOME Keyring or KWallet, then restart devaim.',
    );
  }
  throw new UserFacingError('The system keychain is not available: secrets cannot be saved.');
}
