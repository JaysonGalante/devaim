import type { ModelProvider, VertexStatus } from '../../../shared/contract/agents.ts';
import { text } from '../../../shared/errors.ts';
import type { SettingsStore } from '../../settings/application/ports.ts';
import type { Confirmation } from '../../shared/infrastructure/confirmation-dialog.ts';
import { buildModelProviders } from '../domain/model-providers.ts';
import { assertApiKeyProvider, buildApiKey, buildProviderEnvironment } from '../domain/provider-environment.ts';
import type { ClipboardReader, GoogleCloudGateway, OpencodeGateway, OpenRouterSignIn } from './ports.ts';

const OPENROUTER_PROVIDER_ID = 'openrouter';

interface ProviderDependencies {
  settings: SettingsStore;
  opencode: Pick<OpencodeGateway, 'readCredentials' | 'readProviderCatalog' | 'logOut'>;
  googleCloud: GoogleCloudGateway;
  clipboard: ClipboardReader;
  openRouter: OpenRouterSignIn;
  confirmation: Confirmation;
}

export function listModelProviders({
  settings,
  opencode,
  googleCloud,
}: Pick<ProviderDependencies, 'settings' | 'opencode' | 'googleCloud'>): ModelProvider[] {
  return buildModelProviders({
    credentials: opencode.readCredentials(),
    savedKeyProviderIds: Object.keys(settings.fetchProviderKeys()),
    catalog: opencode.readProviderCatalog(),
    environment: process.env,
    isVertexConnected: Boolean(settings.fetch().vertexProjectId) && googleCloud.hasApplicationDefaultCredentials(),
  });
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

export function fetchProviderEnvironment({ settings }: Pick<ProviderDependencies, 'settings'>): Record<string, string> {
  const { vertexProjectId, vertexLocation } = settings.fetch();
  return buildProviderEnvironment({
    vertex: { projectId: vertexProjectId, location: vertexLocation },
    apiKeys: settings.fetchProviderKeys(),
  });
}

export async function saveProviderKeyFromClipboard(dependencies: ProviderDependencies, providerId: string): Promise<ModelProvider[]> {
  assertApiKeyProvider(providerId);
  dependencies.settings.saveProviderKey(providerId, buildApiKey(await dependencies.clipboard.readText()));
  return listModelProviders(dependencies);
}

export async function signInToOpenRouter(dependencies: ProviderDependencies): Promise<ModelProvider[]> {
  dependencies.settings.saveProviderKey(OPENROUTER_PROVIDER_ID, await dependencies.openRouter.signIn());
  return listModelProviders(dependencies);
}

export async function logOutOfProvider(dependencies: ProviderDependencies, providerId: string): Promise<ModelProvider[]> {
  const isConfirmed = await dependencies.confirmation.confirm({
    message: text('Disconnect {provider}?', { provider: providerId }),
    details: [text('The agents stop using the models of this provider. devaim deletes the key it saved for it.')],
    confirmLabel: text('Disconnect'),
  });
  if (!isConfirmed) return listModelProviders(dependencies);
  if (providerId in dependencies.settings.fetchProviderKeys()) dependencies.settings.deleteProviderKey(providerId);
  if (providerId in dependencies.opencode.readCredentials()) await dependencies.opencode.logOut(providerId);
  return listModelProviders(dependencies);
}
