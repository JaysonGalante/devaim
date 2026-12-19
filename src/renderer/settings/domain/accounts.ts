import { capitalize } from '#shared/capitalize.ts';
import type { AccountsSummary, SecretName } from '#shared/contract';
import { type Text, type TranslatableText, joinTexts, rawText, text } from '#shared/i18n/text.ts';

export type AccountFormId = 'figma' | 'trello' | 'confluence';

// The settings of the accounts, besides the tokens: those of Trello and Confluence.
export type AccountSettingName = 'trelloApiKey' | 'confluenceSiteUrl' | 'confluenceEmail';

// A program of the window that signs in to an account in a terminal, and the steps the user follows in it.
export interface AccountSignIn {
  readonly kind: 'claude-login' | 'gh-login';
  readonly steps: Text;
}

// What the card of an account in Settings → Accounts shows: its name, whether it is connected, what devaim knows of it,
// what devaim uses it for, the action it offers and the form of its settings.
export interface AccountCard {
  readonly id: 'claude' | 'github' | 'google' | AccountFormId;
  readonly title: Text;
  readonly status: Text;
  readonly isConnected: boolean;
  readonly details: Text | null;
  readonly hint: Text;
  readonly action: { readonly type: 'logIn'; readonly signIn: AccountSignIn } | { readonly type: 'logOut' } | null;
  readonly form: AccountFormId | null;
}

// A field of the form of an account: a setting, or a token, which the settings never give back.
export type AccountField =
  | {
      readonly name: AccountSettingName;
      readonly isToken: false;
      readonly label: Text;
      readonly placeholder?: Text;
    }
  | { readonly name: SecretName; readonly isToken: true; readonly label: Text };

export const ACCOUNT_FORMS: Readonly<Record<AccountFormId, readonly AccountField[]>> = {
  figma: [{ name: 'figmaToken', isToken: true, label: text('settings.accounts.figmaToken') }],
  trello: [
    { name: 'trelloApiKey', isToken: false, label: text('settings.accounts.trelloApiKey') },
    { name: 'trelloToken', isToken: true, label: text('settings.accounts.trelloToken') },
  ],
  confluence: [
    {
      name: 'confluenceSiteUrl',
      isToken: false,
      label: text('settings.accounts.confluenceSiteUrl'),
      placeholder: rawText('https://your-company.atlassian.net'),
    },
    { name: 'confluenceEmail', isToken: false, label: text('settings.accounts.confluenceEmail') },
    { name: 'confluenceApiToken', isToken: true, label: text('settings.accounts.confluenceApiToken') },
  ],
};

// The cards of the accounts, in the order of the section: Claude, GitHub, Google, Figma, Trello, Confluence.
export function describeAccounts({ claudeCode, github, googleCloud, trello, confluence, figma }: AccountsSummary): AccountCard[] {
  return [
    {
      id: 'claude',
      title: rawText('Claude'),
      status: claudeCode.isLoggedIn
        ? text('settings.accounts.signedIn')
        : claudeCode.isInstalled
          ? text('settings.accounts.signedOut')
          : text('settings.accounts.claudeCodeMissing'),
      isConnected: claudeCode.isLoggedIn,
      details: claudeCode.isLoggedIn ? joinDetails(listClaudeCodeDetails(claudeCode)) : null,
      hint: text('settings.accounts.claudeHint'),
      action: !claudeCode.isInstalled
        ? null
        : claudeCode.isLoggedIn
          ? { type: 'logOut' }
          : { type: 'logIn', signIn: { kind: 'claude-login', steps: text('settings.accounts.claudeSignInSteps') } },
      form: null,
    },
    {
      id: 'github',
      title: rawText('GitHub'),
      status: github.isLoggedIn
        ? text('settings.accounts.signedIn')
        : github.isInstalled
          ? text('settings.accounts.signedOut')
          : text('settings.accounts.githubCliMissing'),
      isConnected: github.isLoggedIn,
      details: github.login ? rawText(`@${github.login}`) : null,
      hint: text('settings.accounts.githubHint'),
      action:
        github.isInstalled && !github.isLoggedIn
          ? { type: 'logIn', signIn: { kind: 'gh-login', steps: text('settings.accounts.githubSignInSteps') } }
          : null,
      form: null,
    },
    {
      id: 'google',
      title: rawText('Google'),
      status: googleCloud.isInstalled
        ? text('settings.accounts.googleCloudAccounts', { count: googleCloud.accounts.length })
        : text('settings.accounts.googleCloudCliMissing'),
      isConnected: googleCloud.accounts.length > 0,
      details:
        googleCloud.accounts.length > 0
          ? joinTexts(
              googleCloud.accounts.map((account) =>
                account.isActive ? joinTexts([account.email, ' (', text('settings.accounts.active'), ')'], '') : account.email,
              ),
              ', ',
            )
          : null,
      hint: text('settings.accounts.googleHint'),
      action: null,
      form: null,
    },
    {
      id: 'figma',
      title: rawText('Figma'),
      status: figma.isConnected ? text('common.connected') : text('common.notConnected'),
      isConnected: figma.isConnected,
      details: figma.name ? rawText(figma.name) : null,
      hint: text('settings.accounts.figmaHint'),
      action: null,
      form: 'figma',
    },
    {
      id: 'trello',
      title: rawText('Trello'),
      status: trello.isConnected ? text('common.connected') : text('common.notConnected'),
      isConnected: trello.isConnected,
      details: trello.name ? rawText(trello.name) : null,
      hint: text('settings.accounts.trelloHint'),
      action: null,
      form: 'trello',
    },
    {
      id: 'confluence',
      title: rawText('Confluence'),
      status: confluence.isConfigured ? text('settings.accounts.configured') : text('settings.accounts.notConfigured'),
      isConnected: confluence.isConfigured,
      details: confluence.isConfigured
        ? text('settings.accounts.confluenceAccount', { email: confluence.email ?? '', site: confluence.site ?? '' })
        : null,
      hint: text('settings.accounts.confluenceHint'),
      action: null,
      form: 'confluence',
    },
  ];
}

function listClaudeCodeDetails({ email, organization, plan }: AccountsSummary['claudeCode']): Array<Text | string> {
  const planDetail = plan ? text('settings.accounts.plan', { plan: capitalize(plan) }) : null;
  return [email, organization, planDetail].filter((detail): detail is string | TranslatableText => Boolean(detail));
}

function joinDetails(details: Array<Text | string>): Text | null {
  return details.length > 0 ? joinTexts(details, ' · ') : null;
}
