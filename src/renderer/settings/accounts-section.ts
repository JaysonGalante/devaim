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
    h('h2', { class: 'settings-section-title' }, t('settings.accounts.title')),
    h('p', { class: 'muted' }, t('settings.accounts.description')),
    cards,
    terminal.element,
  );
  return { element, onShow: () => loadAccounts() };

  function loadAccounts(load: () => Promise<AccountsSummary> = () => devaim.fetchAccounts()): void {
    renderLoaded(cards, load, buildAccountCards, t('settings.accounts.loading'));
  }

  function buildAccountCards({ claudeCode, github, googleCloud, trello, confluence, figma }: AccountsSummary): HTMLElement[] {
    return [
      buildAccountCard({
        title: 'Claude',
        status: claudeCode.isLoggedIn
          ? t('settings.accounts.signedIn')
          : claudeCode.isInstalled
            ? t('settings.accounts.signedOut')
            : t('settings.accounts.claudeCodeMissing'),
        isConnected: claudeCode.isLoggedIn,
        details: claudeCode.isLoggedIn
          ? [
              claudeCode.email,
              claudeCode.organization,
              claudeCode.plan && t('settings.accounts.plan', { plan: capitalize(claudeCode.plan) }),
            ]
              .filter(Boolean)
              .join(' · ')
          : null,
        hint: t('settings.accounts.claudeHint'),
        actions: claudeCode.isInstalled
          ? [
              claudeCode.isLoggedIn
                ? buildButton(t('settings.accounts.logOut'), () => loadAccounts(() => devaim.logOutOfClaudeCode()), { variant: 'quiet' })
                : buildButton(t('settings.accounts.logIn'), () => terminal.run('claude-login', t('settings.accounts.claudeSignInSteps'))),
            ]
          : [],
      }),
      buildAccountCard({
        title: 'GitHub',
        status: github.isLoggedIn
          ? t('settings.accounts.signedIn')
          : github.isInstalled
            ? t('settings.accounts.signedOut')
            : t('settings.accounts.githubCliMissing'),
        isConnected: github.isLoggedIn,
        details: github.login ? `@${github.login}` : null,
        hint: t('settings.accounts.githubHint'),
        actions:
          github.isInstalled && !github.isLoggedIn
            ? [buildButton(t('settings.accounts.logIn'), () => terminal.run('gh-login', t('settings.accounts.githubSignInSteps')))]
            : [],
      }),
      buildAccountCard({
        title: 'Google',
        status: googleCloud.isInstalled
          ? t('settings.accounts.googleCloudAccounts', { count: googleCloud.accounts.length })
          : t('settings.accounts.googleCloudCliMissing'),
        isConnected: googleCloud.accounts.length > 0,
        details:
          googleCloud.accounts
            .map((account) => `${account.email}${account.isActive ? ` (${t('settings.accounts.active')})` : ''}`)
            .join(', ') || null,
        hint: t('settings.accounts.googleHint'),
      }),
      buildAccountCard({
        title: 'Figma',
        status: figma.isConnected ? t('common.connected') : t('common.notConnected'),
        isConnected: figma.isConnected,
        details: figma.name ?? null,
        hint: t('settings.accounts.figmaHint'),
        body: createSettingsForm({ context, secrets: [{ name: 'figmaToken', label: t('settings.accounts.figmaToken') }] }),
      }),
      buildAccountCard({
        title: 'Trello',
        status: trello.isConnected ? t('common.connected') : t('common.notConnected'),
        isConnected: trello.isConnected,
        details: trello.name ?? null,
        hint: t('settings.accounts.trelloHint'),
        body: createSettingsForm({
          context,
          fields: [{ name: 'trelloApiKey', label: t('settings.accounts.trelloApiKey') }],
          secrets: [{ name: 'trelloToken', label: t('settings.accounts.trelloToken') }],
        }),
      }),
      buildAccountCard({
        title: 'Confluence',
        status: confluence.isConfigured ? t('settings.accounts.configured') : t('settings.accounts.notConfigured'),
        isConnected: confluence.isConfigured,
        details: confluence.isConfigured
          ? t('settings.accounts.confluenceAccount', { email: confluence.email ?? '', site: confluence.site ?? '' })
          : null,
        hint: t('settings.accounts.confluenceHint'),
        body: createSettingsForm({
          context,
          fields: [
            {
              name: 'confluenceSiteUrl',
              label: t('settings.accounts.confluenceSiteUrl'),
              placeholder: 'https://your-company.atlassian.net',
            },
            { name: 'confluenceEmail', label: t('settings.accounts.confluenceEmail') },
          ],
          secrets: [{ name: 'confluenceApiToken', label: t('settings.accounts.confluenceApiToken') }],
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
