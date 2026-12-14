import type { SettingsStore } from '#main/settings/application/ports.ts';
import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { ModelProviderList, VertexStatus } from '#shared/contract';
import { type TranslatableText, text } from '#shared/errors.ts';
import { type ProviderAccount, buildModelProviders, listCredentialIds } from '../domain/model-providers.ts';
import { assertApiKeyProvider, buildApiKey, buildProviderEnvironment } from '../domain/provider-environment.ts';
import type { ClaudeCodeGateway, ClipboardReader, GoogleCloudGateway, OpencodeGateway, OpenRouterSignIn } from './ports.ts';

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
}

export async function listModelProviders({
  settings,
  opencode,
  googleCloud,
}: Pick<ProviderDependencies, 'settings' | 'opencode' | 'googleCloud'>): Promise<ModelProviderList> {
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
  const { vertexProjectId, vertexLocation } = settings.fetch();
  return buildProviderEnvironment({
    vertex: { projectId: vertexProjectId, location: vertexLocation },
    apiKeys: settings.fetchProviderKeys(),
    claudeExecutable: claude.findExecutable(),
  });
}

export async function saveProviderKeyFromClipboard(dependencies: ProviderDependencies, providerId: string): Promise<ModelProviderList> {
  assertApiKeyProvider(providerId);
  dependencies.settings.saveProviderKey(providerId, buildApiKey(await dependencies.clipboard.readText()));
  return listModelProviders(dependencies);
}

export async function signInToOpenRouter(dependencies: ProviderDependencies): Promise<ModelProviderList> {
  dependencies.settings.saveProviderKey(OPENROUTER_PROVIDER_ID, await dependencies.openRouter.signIn());
  return listModelProviders(dependencies);
}

export async function logOutOfProvider(dependencies: ProviderDependencies, providerId: string): Promise<ModelProviderList> {
  const isConfirmed = await dependencies.confirmation.confirm({
    message: text('Disconnect {provider}?', { provider: providerId }),
    details: [text('The agents stop using the models of this provider. devaim deletes the key it saved for it.')],
    confirmLabel: text('Disconnect'),
  });
  if (!isConfirmed) return listModelProviders(dependencies);
  const credentialIds = listCredentialIds(await dependencies.opencode.listProviderAccounts(), providerId);
  if (providerId in dependencies.settings.fetchProviderKeys()) dependencies.settings.deleteProviderKey(providerId);
  if (credentialIds.length > 0) await dependencies.opencode.logOut(providerId, credentialIds);
  return listModelProviders(dependencies);
}

async function fetchProviderAccounts(
  opencode: Pick<OpencodeGateway, 'listProviderAccounts'>,
): Promise<{ accounts: ProviderAccount[]; warning: TranslatableText | null }> {
  try {
    return { accounts: await opencode.listProviderAccounts(), warning: null };
  } catch (error) {
    return {
      accounts: [],
      warning: text('OpenCode did not list its sign-ins, so a provider that you signed in to may show as not connected. Details: {error}', {
        error: buildErrorDetails(error as Error),
      }),
    };
  }
}

function buildErrorDetails(error: Error): string {
  return error.message.length > MAX_ERROR_DETAILS_CHARS ? `${error.message.slice(0, MAX_ERROR_DETAILS_CHARS)}…` : error.message;
}
