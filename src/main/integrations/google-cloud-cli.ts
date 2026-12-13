import fs from 'node:fs';
import path from 'node:path';
import type { AccountsSummary } from '../../shared/contract/agents.ts';
import type { GoogleCloudGateway } from '../agents/application/ports.ts';
import { runCommand } from '../shared/infrastructure/run-command.ts';
import { isCommandInstalled } from '../shared/infrastructure/system.ts';

const APPLICATION_DEFAULT_CREDENTIALS_FILE = 'application_default_credentials.json';

export function createGoogleCloudCli({ homedir }: { homedir: string }): GoogleCloudGateway & {
  fetchAccounts(): Promise<AccountsSummary['googleCloud']>;
} {
  return {
    isInstalled: () => isCommandInstalled('gcloud'),

    hasApplicationDefaultCredentials() {
      const credentialsPath =
        process.env.GOOGLE_APPLICATION_CREDENTIALS ||
        path.join(process.env.CLOUDSDK_CONFIG || path.join(homedir, '.config', 'gcloud'), APPLICATION_DEFAULT_CREDENTIALS_FILE);
      return fs.existsSync(credentialsPath);
    },

    async fetchAccounts() {
      if (!isCommandInstalled('gcloud')) return { isInstalled: false, accounts: [] };
      const accounts = JSON.parse(await runCommand('gcloud', ['auth', 'list', '--format=json'])) as Array<{
        account: string;
        status: string;
      }>;
      return {
        isInstalled: true,
        accounts: accounts.map((account) => ({ email: account.account, isActive: account.status === 'ACTIVE' })),
      };
    },
  };
}
