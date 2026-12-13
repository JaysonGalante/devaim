import type { SecretName } from '../../../shared/contract/settings.ts';
import { UserFacingError } from '../../../shared/errors.ts';
import { readJsonFile, writeJsonFile } from '../../shared/infrastructure/json-file.ts';
import type { SettingsStore } from '../application/ports.ts';
import {
  SECRET_ENVIRONMENT_VARIABLES,
  SECRET_NAMES,
  type SettingsEnvironment,
  type StoredSettings,
  assertEditableSettings,
  buildEditableSettings,
  resolveAppLanguage,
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
}: {
  filePath: () => string;
  environment: SettingsEnvironment;
  encryption: SecretEncryption;
}): SettingsStore {
  const readStored = () => readJsonFile<StoredSettings>(filePath(), {});

  const fetchSecret = (name: SecretName) => {
    const encrypted = readStored().secrets?.[name];
    if (encrypted) return encryption.decrypt(encrypted);
    return environment.variables[SECRET_ENVIRONMENT_VARIABLES[name]] || null;
  };

  const fetch = () => ({
    ...buildEditableSettings(readStored(), environment),
    savedSecrets: Object.fromEntries(SECRET_NAMES.map((name) => [name, Boolean(fetchSecret(name))])) as Record<SecretName, boolean>,
  });

  return {
    fetch,
    fetchSecret,
    fetchAppLanguage: () => resolveAppLanguage(readStored(), environment.locale),
    update({ secrets = {}, ...settingChanges }) {
      assertEditableSettings(settingChanges);
      const stored = readStored();
      writeJsonFile(filePath(), {
        ...stored,
        ...settingChanges,
        secrets: { ...stored.secrets, ...encryptSecrets(secrets, encryption) },
      });
      return fetch();
    },

    fetchProviderKeys() {
      return Object.fromEntries(
        Object.entries(readStored().providerKeys ?? {}).map(([providerId, encrypted]) => [providerId, encryption.decrypt(encrypted)]),
      );
    },

    saveProviderKey(providerId, key) {
      assertEncryptionAvailable(encryption);
      const stored = readStored();
      writeJsonFile(filePath(), { ...stored, providerKeys: { ...stored.providerKeys, [providerId]: encryption.encrypt(key) } });
    },

    deleteProviderKey(providerId) {
      const stored = readStored();
      const { [providerId]: _deletedKey, ...providerKeys } = stored.providerKeys ?? {};
      writeJsonFile(filePath(), { ...stored, providerKeys });
    },
  };
}

function encryptSecrets(secrets: Partial<Record<SecretName, string>>, encryption: SecretEncryption) {
  const entries = Object.entries(secrets).filter(([, value]) => value) as Array<[SecretName, string]>;
  if (entries.length === 0) return {};
  assertEncryptionAvailable(encryption);
  return Object.fromEntries(
    entries.map(([name, value]) => {
      if (!SECRET_NAMES.includes(name)) throw new Error(`Unknown secret ${name}.`);
      return [name, encryption.encrypt(value)];
    }),
  );
}

function assertEncryptionAvailable(encryption: SecretEncryption): void {
  if (!encryption.isAvailable()) throw new UserFacingError('The system keychain is not available: secrets cannot be saved.');
}
