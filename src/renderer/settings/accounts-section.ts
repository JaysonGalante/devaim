import { logOutOfClaudeCode, readAccounts } from '#renderer/settings/index.ts';
import { type Child, buildButton, buildCard, buildPill, h, renderLoaded } from '#renderer/shared/dom.ts';
import { capitalize } from '#renderer/shared/format.ts';
import { createInlineTerminal } from '#renderer/shared/inline-terminal.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import type { AccountsSummary } from '#shared/contract';
import { type Text, type TranslatableText, joinTexts, text } from '#shared/i18n/text.ts';
import type { SettingsContext } from './settings-context.ts';
import { createSettingsForm } from './settings-form.ts';

export function createAccountsSection(context: SettingsContext): Panel {
  const cards = h('div', { class: 'settings-cards' });
  const terminal = createInlineTerminal({ onExit: () => loadAccounts() });
  const element = h(
    'div',
    { class: 'settings-section' },
    h('h2', { class: 'settings-section-title' }, text('settings.accounts.title')),
    h('p', { class: 'muted' }, text('settings.accounts.description')),
    cards,
    terminal.element,
  );
  return { element, onShow: () => loadAccounts() };

  function loadAccounts(load: () => Promise<AccountsSummary> = () => readAccounts(windowData())): void {
    renderLoaded(cards, load, buildAccountCards, text('settings.accounts.loading'));
  }

  function buildAccountCards({ claudeCode, github, googleCloud, trello, confluence, figma }: AccountsSummary): HTMLElement[] {
    return [
      buildAccountCard({
        title: 'Claude',
        status: claudeCode.isLoggedIn
          ? text('settings.accounts.signedIn')
          : claudeCode.isInstalled
            ? text('settings.accounts.signedOut')
            : text('settings.accounts.claudeCodeMissing'),
        isConnected: claudeCode.isLoggedIn,
        details: claudeCode.isLoggedIn ? joinDetails(listClaudeCodeDetails(claudeCode)) : null,
        hint: text('settings.accounts.claudeHint'),
        actions: claudeCode.isInstalled
          ? [
              claudeCode.isLoggedIn
                ? buildButton(text('settings.accounts.logOut'), () => loadAccounts(() => logOutOfClaudeCode(windowData())), {
                    variant: 'quiet',
                  })
                : buildButton(text('settings.accounts.logIn'), () =>
                    terminal.run('claude-login', text('settings.accounts.claudeSignInSteps')),
                  ),
            ]
          : [],
      }),
      buildAccountCard({
        title: 'GitHub',
        status: github.isLoggedIn
          ? text('settings.accounts.signedIn')
          : github.isInstalled
            ? text('settings.accounts.signedOut')
            : text('settings.accounts.githubCliMissing'),
        isConnected: github.isLoggedIn,
        details: github.login ? `@${github.login}` : null,
        hint: text('settings.accounts.githubHint'),
        actions:
          github.isInstalled && !github.isLoggedIn
            ? [buildButton(text('settings.accounts.logIn'), () => terminal.run('gh-login', text('settings.accounts.githubSignInSteps')))]
            : [],
      }),
      buildAccountCard({
        title: 'Google',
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
      }),
      buildAccountCard({
        title: 'Figma',
        status: figma.isConnected ? text('common.connected') : text('common.notConnected'),
        isConnected: figma.isConnected,
        details: figma.name ?? null,
        hint: text('settings.accounts.figmaHint'),
        body: createSettingsForm({ context, secrets: [{ name: 'figmaToken', label: text('settings.accounts.figmaToken') }] }),
      }),
      buildAccountCard({
        title: 'Trello',
        status: trello.isConnected ? text('common.connected') : text('common.notConnected'),
        isConnected: trello.isConnected,
        details: trello.name ?? null,
        hint: text('settings.accounts.trelloHint'),
        body: createSettingsForm({
          context,
          fields: [{ name: 'trelloApiKey', label: text('settings.accounts.trelloApiKey') }],
          secrets: [{ name: 'trelloToken', label: text('settings.accounts.trelloToken') }],
        }),
      }),
      buildAccountCard({
        title: 'Confluence',
        status: confluence.isConfigured ? text('settings.accounts.configured') : text('settings.accounts.notConfigured'),
        isConnected: confluence.isConfigured,
        details: confluence.isConfigured
          ? text('settings.accounts.confluenceAccount', { email: confluence.email ?? '', site: confluence.site ?? '' })
          : null,
        hint: text('settings.accounts.confluenceHint'),
        body: createSettingsForm({
          context,
          fields: [
            {
              name: 'confluenceSiteUrl',
              label: text('settings.accounts.confluenceSiteUrl'),
              placeholder: 'https://your-company.atlassian.net',
            },
            { name: 'confluenceEmail', label: text('settings.accounts.confluenceEmail') },
          ],
          secrets: [{ name: 'confluenceApiToken', label: text('settings.accounts.confluenceApiToken') }],
        }),
      }),
    ];
  }
}

function buildAccountCard({
  title,
  status,
  isConnected,
  details,
  hint,
  actions = [],
  body = null,
}: {
  title: string;
  status: Text | string;
  isConnected: boolean;
  details: Text | string | null;
  hint: Text | string;
  actions?: Child[];
  body?: Child;
}): HTMLElement {
  return buildCard(
    { title, actions: [buildPill(status, isConnected ? 'success' : 'neutral'), ...actions] },
    details ? h('p', {}, details) : null,
    h('p', { class: 'field-hint' }, hint),
    body,
  );
}

function listClaudeCodeDetails({ email, organization, plan }: AccountsSummary['claudeCode']): Array<Text | string> {
  const planDetail = plan ? text('settings.accounts.plan', { plan: capitalize(plan) }) : null;
  return [email, organization, planDetail].filter((detail): detail is string | TranslatableText => Boolean(detail));
}

function joinDetails(details: Array<Text | string>): Text | null {
  return details.length > 0 ? joinTexts(details, ' · ') : null;
}
