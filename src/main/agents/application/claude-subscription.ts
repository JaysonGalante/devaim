import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { ClaudeSubscriptionSetup } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { type TranslatableText, text } from '#shared/i18n/text.ts';
import {
  CLAUDE_AGENT_PROVIDER_ID,
  CLAUDE_LOGIN_METHOD_ID,
  buildClaudeSubscriptionSetup,
  describeConnectProblem,
} from '../domain/claude-subscription.ts';
import { listCredentialIds } from '../domain/model-providers.ts';
import { invalidateModelCatalog } from './model-catalog.ts';
import type { ClaudeCodeGateway, ModelCatalogStore, OpencodeGateway } from './ports.ts';

export interface ClaudeConnectionState {
  running: Promise<void> | null;
  problem: TranslatableText | null;
}

interface ClaudeSubscriptionDependencies {
  variables: Record<string, string | undefined>;
  claudeConnection: ClaudeConnectionState;
  claude: Pick<ClaudeCodeGateway, 'fetchAccount'>;
  opencode: Pick<OpencodeGateway, 'listProviderAccounts' | 'connectExternalLogin' | 'logOut'>;
  savedModelCatalog: ModelCatalogStore;
}

export function createClaudeConnectionState(): ClaudeConnectionState {
  return { running: null, problem: null };
}

export async function fetchClaudeSubscription({
  variables,
  claudeConnection,
  claude,
  opencode,
}: ClaudeSubscriptionDependencies): Promise<ClaudeSubscriptionSetup> {
  const [account, isConnected] = await Promise.all([claude.fetchAccount(), hasClaudeAgentConnection(opencode)]);
  return buildClaudeSubscriptionSetup({
    isInstalled: account.isInstalled,
    isSignedIn: account.isLoggedIn,
    authMethod: account.authMethod ?? null,
    plan: account.plan ?? null,
    isConnected,
    isConnecting: claudeConnection.running !== null,
    connectProblem: claudeConnection.problem,
    variables,
  });
}

export async function connectClaudeSubscription(dependencies: ClaudeSubscriptionDependencies): Promise<ClaudeSubscriptionSetup> {
  const { claudeConnection } = dependencies;
  claudeConnection.running ??= connectOpencode(dependencies).finally(() => {
    claudeConnection.running = null;
  });
  await claudeConnection.running;
  invalidateModelCatalog(dependencies);
  return fetchClaudeSubscription(dependencies);
}

export async function disconnectClaudeSubscription(
  dependencies: ClaudeSubscriptionDependencies & { confirmation: Confirmation },
): Promise<ClaudeSubscriptionSetup> {
  const isConfirmed = await dependencies.confirmation.confirm({
    message: text('settings.claudeSubscription.disconnectConfirm'),
    details: [text('settings.claudeSubscription.disconnectDetails')],
    confirmLabel: text('settings.claudeSubscription.disconnect'),
  });
  if (isConfirmed) {
    await removeClaudeAgentConnection(dependencies.opencode);
    invalidateModelCatalog(dependencies);
  }
  return fetchClaudeSubscription(dependencies);
}

async function connectOpencode({ claudeConnection, opencode }: ClaudeSubscriptionDependencies): Promise<void> {
  claudeConnection.problem = null;
  const error = await waitForClaudeAgentModels(opencode);
  if (!error) return;
  claudeConnection.problem = error.text;
  await removeClaudeAgentConnection(opencode);
  throw error;
}

async function waitForClaudeAgentModels(opencode: ClaudeSubscriptionDependencies['opencode']): Promise<UserFacingError | null> {
  try {
    const result = await opencode.connectExternalLogin(CLAUDE_AGENT_PROVIDER_ID, CLAUDE_LOGIN_METHOD_ID);
    if (result.isConnected) return null;
    if (result.problem) {
      const { key, params } = describeConnectProblem(result.problem);
      return new UserFacingError(key, params);
    }
    return new UserFacingError('errors.claudeSubscription.modelsTimeout');
  } catch (error) {
    return new UserFacingError('errors.claudeSubscription.modelsFailed', { error: (error as Error).message });
  }
}

async function hasClaudeAgentConnection(opencode: ClaudeSubscriptionDependencies['opencode']): Promise<boolean> {
  try {
    return listCredentialIds(await opencode.listProviderAccounts(), CLAUDE_AGENT_PROVIDER_ID).length > 0;
  } catch {
    return false;
  }
}

async function removeClaudeAgentConnection(opencode: ClaudeSubscriptionDependencies['opencode']): Promise<void> {
  const credentialIds = listCredentialIds(await opencode.listProviderAccounts(), CLAUDE_AGENT_PROVIDER_ID);
  if (credentialIds.length > 0) await opencode.logOut(credentialIds);
}
