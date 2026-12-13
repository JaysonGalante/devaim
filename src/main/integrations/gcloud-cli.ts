import type { AccountsSummary } from '../../shared/contract/agents.ts';
import { runCommand } from '../shared/infrastructure/run-command.ts';
import { isCommandInstalled } from '../shared/infrastructure/system.ts';

export async function fetchGoogleCloudAccounts(): Promise<AccountsSummary['googleCloud']> {
  if (!isCommandInstalled('gcloud')) return { isInstalled: false, accounts: [] };
  const accounts = JSON.parse(await runCommand('gcloud', ['auth', 'list', '--format=json'])) as Array<{ account: string; status: string }>;
  return { isInstalled: true, accounts: accounts.map((account) => ({ email: account.account, isActive: account.status === 'ACTIVE' })) };
}
