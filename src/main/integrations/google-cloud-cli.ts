import fs from 'node:fs';
import path from 'node:path';
import type { GoogleCloudGateway } from '#main/agents/application/ports.ts';
import { runCommand } from '#main/shared/infrastructure/run-command.ts';
import { isCommandInstalled } from '#main/shared/infrastructure/system.ts';
import type { AccountsSummary } from '#shared/contract';

const APPLICATION_DEFAULT_CREDENTIALS_FILE = 'application_default_credentials.json';

export function applicationDefaultCredentialsPath(homedir: string, environment: NodeJS.ProcessEnv): string {
  return (
    environment.GOOGLE_APPLICATION_CREDENTIALS ||
    path.join(environment.CLOUDSDK_CONFIG || path.join(homedir, '.config', 'gcloud'), APPLICATION_DEFAULT_CREDENTIALS_FILE)
  );
}

export function createGoogleCloudCli({ homedir }: { homedir: string }): GoogleCloudGateway & {
  fetchAccounts(): Promise<AccountsSummary['googleCloud']>;
} {
  return {
    isInstalled: () => isCommandInstalled('gcloud'),

    hasApplicationDefaultCredentials() {
      return fs.existsSync(applicationDefaultCredentialsPath(homedir, process.env));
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
