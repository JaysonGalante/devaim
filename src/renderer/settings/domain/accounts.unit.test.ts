import { describe, expect, it } from 'vitest';
import type { AccountsSummary } from '#shared/contract';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { generateAccounts } from '#test-support/generators/settings.ts';
import { ACCOUNT_FORMS, type AccountCard, describeAccounts } from './accounts.ts';

const render = createTextRenderer('en');

const CONNECTED: AccountsSummary = {
  claudeCode: { isInstalled: true, isLoggedIn: true, email: 'demo@acme.dev', organization: 'Acme', plan: 'max' },
  github: { isInstalled: true, isLoggedIn: true, login: 'demo-user' },
  googleCloud: {
    isInstalled: true,
    accounts: [
      { email: 'demo@acme.dev', isActive: true },
      { email: 'other@acme.dev', isActive: false },
    ],
  },
  trello: { isConnected: true, name: 'Demo User (@demo)' },
  confluence: { isConfigured: true, site: 'https://acme.atlassian.net', email: 'demo@acme.dev' },
  figma: { isConnected: true, name: 'demo (demo@example.com)' },
};

// A card as the user reads it, in English.
function readCard({ id, title, status, isConnected, details, hint, action, form }: AccountCard) {
  return {
    id,
    title: render(title),
    status: render(status),
    isConnected,
    details: details && render(details),
    hint: render(hint),
    action: action && (action.type === 'logIn' ? { logIn: action.signIn.kind, steps: render(action.signIn.steps) } : 'logOut'),
    form,
  };
}

describe('describeAccounts', () => {
  it('describes each account connected, in the order of the section, with what devaim knows of it', () => {
    expect(describeAccounts(CONNECTED).map(readCard)).toEqual([
      {
        id: 'claude',
        title: 'Claude',
        status: 'Signed in',
        isConnected: true,
        details: 'demo@acme.dev · Acme · Max plan',
        hint: 'Your Claude Code account. To run the agents with Claude, also connect Claude in Model providers.',
        action: 'logOut',
        form: null,
      },
      {
        id: 'github',
        title: 'GitHub',
        status: 'Signed in',
        isConnected: true,
        details: '@demo-user',
        hint: 'Used to load issues, pull requests and stacks.',
        action: null,
        form: null,
      },
      {
        id: 'google',
        title: 'Google',
        status: '2 Google Cloud accounts',
        isConnected: true,
        details: 'demo@acme.dev (active), other@acme.dev',
        hint: 'Google Drive, Gmail and Calendar reach the agents through MCP servers: add them in Connectors, then log in there.',
        action: null,
        form: null,
      },
      {
        id: 'figma',
        title: 'Figma',
        status: 'Connected',
        isConnected: true,
        details: 'demo (demo@example.com)',
        hint: 'Used to show the mockups of DRI projects. Create a personal access token in Figma, under Settings > Security.',
        action: null,
        form: 'figma',
      },
      {
        id: 'trello',
        title: 'Trello',
        status: 'Connected',
        isConnected: true,
        details: 'Demo User (@demo)',
        hint: 'Used to load cards and the cards assigned to you. Create a key and a token at trello.com/power-ups/admin.',
        action: null,
        form: 'trello',
      },
      {
        id: 'confluence',
        title: 'Confluence',
        status: 'Configured',
        isConnected: true,
        details: 'demo@acme.dev on https://acme.atlassian.net',
        hint: 'Used to copy the pages of DRI projects. Create an API token at id.atlassian.com.',
        action: null,
        form: 'confluence',
      },
    ]);
  });

  it('offers to sign in to Claude Code and GitHub in a terminal when they are installed, signed out', () => {
    const cards = describeAccounts(
      generateAccounts({
        claudeCode: { isInstalled: true, isLoggedIn: false },
        github: { isInstalled: true, isLoggedIn: false },
        googleCloud: { isInstalled: true, accounts: [] },
      }),
    ).map(readCard);

    expect(cards.slice(0, 3).map(({ status, isConnected, details, action }) => ({ status, isConnected, details, action }))).toEqual([
      {
        status: 'Signed out',
        isConnected: false,
        details: null,
        action: { logIn: 'claude-login', steps: 'Follow the steps to sign in to Claude.' },
      },
      {
        status: 'Signed out',
        isConnected: false,
        details: null,
        action: { logIn: 'gh-login', steps: 'Follow the steps to sign in to GitHub.' },
      },
      { status: '0 Google Cloud accounts', isConnected: false, details: null, action: null },
    ]);
  });

  it('says which tools are not installed, with no action', () => {
    const cards = describeAccounts(
      generateAccounts({
        claudeCode: { isInstalled: false, isLoggedIn: false },
        github: { isInstalled: false, isLoggedIn: false },
        googleCloud: { isInstalled: false, accounts: [] },
      }),
    ).map(readCard);

    expect(cards.slice(0, 3).map(({ status, action }) => ({ status, action }))).toEqual([
      { status: 'Claude Code is not installed', action: null },
      { status: 'The GitHub CLI is not installed', action: null },
      { status: 'The Google Cloud CLI is not installed', action: null },
    ]);
  });

  it('says what is not connected or configured, without details', () => {
    const cards = describeAccounts(
      generateAccounts({
        trello: { isConnected: false, error: 'invalid key' },
        figma: { isConnected: false, error: 'Invalid token' },
        confluence: { isConfigured: false, site: 'https://acme.atlassian.net', email: null },
      }),
    ).map(readCard);

    expect(cards.slice(3).map(({ status, isConnected, details }) => ({ status, isConnected, details }))).toEqual([
      { status: 'Not connected', isConnected: false, details: null },
      { status: 'Not connected', isConnected: false, details: null },
      { status: 'Not configured', isConnected: false, details: null },
    ]);
  });

  it.each([
    { label: 'nothing', claudeCode: { email: null, organization: null, plan: null }, details: null },
    { label: 'a plan', claudeCode: { plan: 'pro' }, details: 'Pro plan' },
    { label: 'an email and an organization', claudeCode: { email: 'me@acme.dev', organization: 'Acme' }, details: 'me@acme.dev · Acme' },
  ])('shows what Claude Code says of the account signed in: $label', ({ claudeCode, details }) => {
    const [claude] = describeAccounts(generateAccounts({ claudeCode: { isInstalled: true, isLoggedIn: true, ...claudeCode } })).map(
      readCard,
    );

    expect(claude?.details).toBe(details);
  });

  it('shows no Claude Code details while signed out, even when Claude Code gives some', () => {
    const [claude] = describeAccounts(
      generateAccounts({ claudeCode: { isInstalled: true, isLoggedIn: false, email: 'me@acme.dev', organization: 'Acme', plan: 'max' } }),
    ).map(readCard);

    expect(claude?.details).toBeNull();
  });

  it('shows no GitHub login when gh gives none', () => {
    const github = describeAccounts(generateAccounts({ github: { isInstalled: true, isLoggedIn: true } })).map(readCard)[1];

    expect(github?.details).toBeNull();
  });
});

describe('ACCOUNT_FORMS', () => {
  it('holds the settings and the tokens of Figma, Trello and Confluence, in the order of their forms', () => {
    expect(
      Object.fromEntries(
        Object.entries(ACCOUNT_FORMS).map(([form, fields]) => [
          form,
          fields.map((field) => ({
            name: field.name,
            isToken: field.isToken,
            label: render(field.label),
            placeholder: !field.isToken && field.placeholder ? render(field.placeholder) : undefined,
          })),
        ]),
      ),
    ).toEqual({
      figma: [{ name: 'figmaToken', isToken: true, label: 'Figma personal access token', placeholder: undefined }],
      trello: [
        { name: 'trelloApiKey', isToken: false, label: 'Trello API key', placeholder: undefined },
        { name: 'trelloToken', isToken: true, label: 'Trello token', placeholder: undefined },
      ],
      confluence: [
        { name: 'confluenceSiteUrl', isToken: false, label: 'Confluence site URL', placeholder: 'https://your-company.atlassian.net' },
        { name: 'confluenceEmail', isToken: false, label: 'Confluence email', placeholder: undefined },
        { name: 'confluenceApiToken', isToken: true, label: 'Confluence API token', placeholder: undefined },
      ],
    });
  });
});
