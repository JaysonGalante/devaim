import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { ClaudeSubscriptionSetup } from '#shared/contract';
import { type TranslatableText, UserFacingError, text } from '#shared/errors.ts';
import {
  CLAUDE_AGENT_PROVIDER_ID,
  CLAUDE_LOGIN_METHOD_ID,
  buildClaudeSubscriptionSetup,
  describeConnectProblem,
} from '../domain/claude-subscription.ts';
import { listCredentialIds } from '../domain/model-providers.ts';
import type { ClaudeCodeGateway, OpencodeGateway } from './ports.ts';

export interface ClaudeConnectionState {
  running: Promise<void> | null;
  problem: TranslatableText | null;
}

interface ClaudeSubscriptionDependencies {
  variables: Record<string, string | undefined>;
  claudeConnection: ClaudeConnectionState;
  claude: Pick<ClaudeCodeGateway, 'fetchAccount'>;
  opencode: Pick<OpencodeGateway, 'listProviderAccounts' | 'connectExternalLogin' | 'logOut'>;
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
  return fetchClaudeSubscription(dependencies);
}

export async function disconnectClaudeSubscription(
  dependencies: ClaudeSubscriptionDependencies & { confirmation: Confirmation },
): Promise<ClaudeSubscriptionSetup> {
  const isConfirmed = await dependencies.confirmation.confirm({
    message: text('Disconnect the Claude subscription?'),
    details: [text('The agents stop using the Claude models of your plan. Claude Code stays signed in.')],
    confirmLabel: text('Disconnect'),
  });
  if (isConfirmed) await removeClaudeAgentConnection(dependencies.opencode);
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
    return new UserFacingError('OpenCode did not list the Claude models in time. Try again in a moment.');
  } catch (error) {
    return new UserFacingError('OpenCode stopped before it listed the Claude models: {error}', { error: (error as Error).message });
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
  if (credentialIds.length > 0) await opencode.logOut(CLAUDE_AGENT_PROVIDER_ID, credentialIds);
}
