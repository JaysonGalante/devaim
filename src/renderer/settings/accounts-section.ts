import { devaim } from '#renderer/shared/api.ts';
import { type Child, buildButton, buildCard, buildPill, h, renderLoaded } from '#renderer/shared/dom.ts';
import { capitalize } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import { createInlineTerminal } from '#renderer/shared/inline-terminal.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { AccountsSummary } from '#shared/contract';
import type { SettingsContext } from './settings-context.ts';
import { createSettingsForm } from './settings-form.ts';

export function createAccountsSection(context: SettingsContext): Panel {
  const cards = h('div', { class: 'settings-cards' });
  const terminal = createInlineTerminal({ onExit: () => loadAccounts() });
  const element = h(
    'div',
    { class: 'settings-section' },
    h('h2', { class: 'settings-section-title' }, t('Accounts')),
    h('p', { class: 'muted' }, t('The accounts devaim and its agents use. Tokens are encrypted with the system keychain.')),
    cards,
    terminal.element,
  );
  return { element, onShow: () => loadAccounts() };

  function loadAccounts(load: () => Promise<AccountsSummary> = () => devaim.fetchAccounts()): void {
    renderLoaded(cards, load, buildAccountCards, t('Loading your accounts…'));
  }

  function buildAccountCards({ claudeCode, github, googleCloud, trello, confluence, figma }: AccountsSummary): HTMLElement[] {
    return [
      buildAccountCard({
        title: 'Claude',
        status: claudeCode.isLoggedIn ? t('Signed in') : claudeCode.isInstalled ? t('Signed out') : t('Claude Code is not installed'),
        isConnected: claudeCode.isLoggedIn,
        details: claudeCode.isLoggedIn
          ? [claudeCode.email, claudeCode.organization, claudeCode.plan && t('{plan} plan', { plan: capitalize(claudeCode.plan) })]
              .filter(Boolean)
              .join(' · ')
          : null,
        hint: t(
          'Your Claude Code account. Your memories belong to it. To run the agents with Claude, also connect Claude in Model providers.',
        ),
        actions: claudeCode.isInstalled
          ? [
              claudeCode.isLoggedIn
                ? buildButton(t('Log out'), () => loadAccounts(() => devaim.logOutOfClaudeCode()), { variant: 'quiet' })
                : buildButton(t('Log in'), () => terminal.run('claude-login', t('Follow the steps to sign in to Claude.'))),
            ]
          : [],
      }),
      buildAccountCard({
        title: 'GitHub',
        status: github.isLoggedIn ? t('Signed in') : github.isInstalled ? t('Signed out') : t('The GitHub CLI is not installed'),
        isConnected: github.isLoggedIn,
        details: github.login ? `@${github.login}` : null,
        hint: t('Used to load issues, pull requests and stacks.'),
        actions:
          github.isInstalled && !github.isLoggedIn
            ? [buildButton(t('Log in'), () => terminal.run('gh-login', t('Follow the steps to sign in to GitHub.')))]
            : [],
      }),
      buildAccountCard({
        title: 'Google',
        status: googleCloud.isInstalled
          ? t('{count} Google Cloud accounts', { count: googleCloud.accounts.length })
          : t('The Google Cloud CLI is not installed'),
        isConnected: googleCloud.accounts.length > 0,
        details: googleCloud.accounts.map((account) => `${account.email}${account.isActive ? ` (${t('active')})` : ''}`).join(', ') || null,
        hint: t('Google Drive, Gmail and Calendar reach the agents through MCP servers: add them in Connectors, then log in there.'),
      }),
      buildAccountCard({
        title: 'Figma',
        status: figma.isConnected ? t('Connected') : t('Not connected'),
        isConnected: figma.isConnected,
        details: figma.name ?? null,
        hint: t('Used to show the mockups of DRI projects. Create a personal access token in Figma, under Settings > Security.'),
        body: createSettingsForm({ context, secrets: [{ name: 'figmaToken', label: t('Figma personal access token') }] }),
      }),
      buildAccountCard({
        title: 'Trello',
        status: trello.isConnected ? t('Connected') : t('Not connected'),
        isConnected: trello.isConnected,
        details: trello.name ?? null,
        hint: t('Used to load cards and the cards assigned to you. Create a key and a token at trello.com/power-ups/admin.'),
        body: createSettingsForm({
          context,
          fields: [{ name: 'trelloApiKey', label: t('Trello API key') }],
          secrets: [{ name: 'trelloToken', label: t('Trello token') }],
        }),
      }),
      buildAccountCard({
        title: 'Confluence',
        status: confluence.isConfigured ? t('Configured') : t('Not configured'),
        isConnected: confluence.isConfigured,
        details: confluence.isConfigured ? t('{email} on {site}', { email: confluence.email ?? '', site: confluence.site ?? '' }) : null,
        hint: t('Used to copy the pages of DRI projects. Create an API token at id.atlassian.com.'),
        body: createSettingsForm({
          context,
          fields: [
            { name: 'confluenceSiteUrl', label: t('Confluence site URL'), placeholder: 'https://your-company.atlassian.net' },
            { name: 'confluenceEmail', label: t('Confluence email') },
          ],
          secrets: [{ name: 'confluenceApiToken', label: t('Confluence API token') }],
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
  status: string;
  isConnected: boolean;
  details: string | null;
  hint: string;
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
