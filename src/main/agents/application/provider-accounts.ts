import type { SettingsStore } from '#main/settings/application/ports.ts';
import { isMcpAccountId } from '#main/shared/domain/mcp-account.ts';
import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { ModelProviderList, Settings, VertexStatus } from '#shared/contract';
import { type TranslatableText, text } from '#shared/i18n/text.ts';
import { LOCAL_PROVIDER_ID } from '../domain/local-models.ts';
import { type ProviderAccount, buildModelProviders, isFeaturedProvider, listCredentialIds } from '../domain/model-providers.ts';
import { assertApiKeyProvider, buildApiKey, buildEnteredApiKey, buildProviderEnvironment } from '../domain/provider-environment.ts';
import { invalidateModelCatalog } from './model-catalog.ts';
import type {
  ClaudeCodeGateway,
  ClipboardReader,
  GoogleCloudGateway,
  ModelCatalogStore,
  OpencodeGateway,
  OpenRouterSignIn,
} from './ports.ts';

const OPENROUTER_PROVIDER_ID = 'openrouter';
const MAX_ERROR_DETAILS_CHARS = 240;

interface ProviderDependencies {
  settings: SettingsStore;
  opencode: Pick<OpencodeGateway, 'listProviderAccounts' | 'logOut'>;
  googleCloud: GoogleCloudGateway;
  claude: Pick<ClaudeCodeGateway, 'findExecutable'>;
  clipboard: ClipboardReader;
  openRouter: OpenRouterSignIn;
  confirmation: Confirmation;
  savedModelCatalog: ModelCatalogStore;
}

export async function listModelProviders({
  settings,
  opencode,
  googleCloud,
}: {
  settings: SettingsStore;
  opencode: Pick<OpencodeGateway, 'listProviderAccounts'>;
  googleCloud: GoogleCloudGateway;
}): Promise<ModelProviderList> {
  const { accounts, warning } = await fetchProviderAccounts(opencode);
  const providers = buildModelProviders({
    accounts,
    savedKeyProviderIds: Object.keys(settings.fetchProviderKeys()),
    isVertexConnected: Boolean(settings.fetch().vertexProjectId) && googleCloud.hasApplicationDefaultCredentials(),
  });
  return { providers, warning };
}

export function fetchVertexStatus({ settings, googleCloud }: Pick<ProviderDependencies, 'settings' | 'googleCloud'>): VertexStatus {
  const { vertexProjectId, vertexLocation } = settings.fetch();
  return {
    isGcloudInstalled: googleCloud.isInstalled(),
    isSignedIn: googleCloud.hasApplicationDefaultCredentials(),
    projectId: vertexProjectId,
    location: vertexLocation,
  };
}

export function fetchProviderEnvironment({ settings, claude }: Pick<ProviderDependencies, 'settings' | 'claude'>): Record<string, string> {
  const { vertexProjectId, vertexLocation, areFreeModelsEnabled, disabledProviderIds } = settings.fetch();
  return buildProviderEnvironment({
    vertex: { projectId: vertexProjectId, location: vertexLocation },
    apiKeys: settings.fetchProviderKeys(),
    claudeExecutable: claude.findExecutable(),
    areFreeModelsEnabled,
    disabledProviderIds,
  });
}

export async function saveProviderKeyFromClipboard(dependencies: ProviderDependencies, providerId: string): Promise<ModelProviderList> {
  assertApiKeyProvider(providerId);
  dependencies.settings.saveProviderKey(providerId, buildApiKey(await dependencies.clipboard.readText()));
  return listModelProviders(dependencies);
}

export async function saveProviderKey(dependencies: ProviderDependencies, providerId: string, rawKey: string): Promise<ModelProviderList> {
  assertApiKeyProvider(providerId);
  dependencies.settings.saveProviderKey(providerId, buildEnteredApiKey(rawKey));
  return listModelProviders(dependencies);
}

export async function signInToOpenRouter(dependencies: ProviderDependencies): Promise<ModelProviderList> {
  dependencies.settings.saveProviderKey(OPENROUTER_PROVIDER_ID, await dependencies.openRouter.signIn());
  return listModelProviders(dependencies);
}

export async function logOutOfProvider(dependencies: ProviderDependencies, providerId: string): Promise<ModelProviderList> {
  if (isMcpAccountId(providerId)) throw new Error(`${providerId} is the account of an MCP server, not of a model provider.`);
  const isConfirmed = await dependencies.confirmation.confirm({
    message: text('settings.providers.disconnectConfirm', { provider: providerId }),
    details: [text('settings.providers.disconnectDetails')],
    confirmLabel: text('settings.providers.disconnect'),
  });
  if (!isConfirmed) return listModelProviders(dependencies);
  const credentialIds = listCredentialIds(await dependencies.opencode.listProviderAccounts(), providerId);
  if (providerId in dependencies.settings.fetchProviderKeys()) dependencies.settings.deleteProviderKey(providerId);
  if (credentialIds.length > 0) await dependencies.opencode.logOut(credentialIds);
  invalidateModelCatalog(dependencies);
  return listModelProviders(dependencies);
}

export async function setProviderEnabled(
  { settings, opencode }: Pick<ProviderDependencies, 'settings' | 'opencode'>,
  providerId: string,
  isEnabled: boolean,
): Promise<Settings> {
  if (!isEnabled) await assertKnownProvider(opencode, providerId);
  const otherDisabledIds = settings.fetch().disabledProviderIds.filter((disabledId) => disabledId !== providerId);
  settings.saveDisabledProviderIds(isEnabled ? otherDisabledIds : [...otherDisabledIds, providerId]);
  return settings.fetch();
}

async function assertKnownProvider(opencode: Pick<OpencodeGateway, 'listProviderAccounts'>, providerId: string): Promise<void> {
  if (providerId === LOCAL_PROVIDER_ID || isFeaturedProvider(providerId)) return;
  if (listCredentialIds(await opencode.listProviderAccounts(), providerId).length === 0)
    throw new Error(`devaim does not know the provider ${providerId}.`);
}

async function fetchProviderAccounts(
  opencode: Pick<OpencodeGateway, 'listProviderAccounts'>,
): Promise<{ accounts: ProviderAccount[]; warning: TranslatableText | null }> {
  try {
    return { accounts: await opencode.listProviderAccounts(), warning: null };
  } catch (error) {
    return {
      accounts: [],
      warning: text('settings.providers.accountsWarning', {
        error: buildErrorDetails(error as Error),
      }),
    };
  }
}

function buildErrorDetails(error: Error): string {
  return error.message.length > MAX_ERROR_DETAILS_CHARS ? `${error.message.slice(0, MAX_ERROR_DETAILS_CHARS)}…` : error.message;
}
