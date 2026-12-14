import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { AccountsSummary } from '#shared/contract';
import { encodeErrorMessage } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import type { SettingsStore } from './ports.ts';

export interface AccountGateways {
  claude: { fetchAccount(): Promise<AccountsSummary['claudeCode']>; logOut(): Promise<void> };
  github: { isInstalled(): boolean; fetchLogin(): Promise<string | null> };
  trello: { fetchMemberName(): Promise<string> };
  figma: { fetchUserName(): Promise<string> };
  fetchGoogleCloudAccounts(): Promise<AccountsSummary['googleCloud']>;
}

interface AccountDependencies {
  settings: SettingsStore;
  accounts: AccountGateways;
  confirmation: Confirmation;
}

export async function fetchAccounts({ settings, accounts }: AccountDependencies): Promise<AccountsSummary> {
  const [claudeCode, githubLogin, googleCloud, trello, figma] = await Promise.all([
    accounts.claude.fetchAccount(),
    accounts.github.isInstalled() ? accounts.github.fetchLogin() : Promise.resolve(null),
    accounts.fetchGoogleCloudAccounts(),
    describeConnection(() => accounts.trello.fetchMemberName()),
    describeConnection(() => accounts.figma.fetchUserName()),
  ]);
  const { confluenceSiteUrl, confluenceEmail } = settings.fetch();
  return {
    claudeCode,
    github: { isInstalled: accounts.github.isInstalled(), isLoggedIn: Boolean(githubLogin), ...(githubLogin && { login: githubLogin }) },
    googleCloud,
    trello,
    figma,
    confluence: {
      isConfigured: Boolean(confluenceSiteUrl && confluenceEmail && settings.fetchSecret('confluenceApiToken')),
      site: confluenceSiteUrl || null,
      email: confluenceEmail || null,
    },
  };
}

export async function logOutOfClaudeCode(dependencies: AccountDependencies): Promise<AccountsSummary> {
  const isConfirmed = await dependencies.confirmation.confirm({
    message: text('settings.accounts.logOutConfirm'),
    details: [text('settings.accounts.logOutDetails')],
    confirmLabel: text('settings.accounts.logOut'),
  });
  if (isConfirmed) await dependencies.accounts.claude.logOut();
  return fetchAccounts(dependencies);
}

async function describeConnection(fetchName: () => Promise<string>): Promise<{ isConnected: boolean; name?: string; error?: string }> {
  try {
    return { isConnected: true, name: await fetchName() };
  } catch (error) {
    return { isConnected: false, error: encodeErrorMessage(error) };
  }
}
