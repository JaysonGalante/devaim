import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { CLAUDE_INSTALLER_URL, createClaudeCli } from '#main/integrations/claude-cli.ts';
import { createOpencodeCli } from '#main/integrations/opencode-cli.ts';
import { UserFacingError } from '#shared/errors.ts';
import { FAKE_BIN_DIRECTORY } from '#test-support/fake-binaries.ts';
import { createFakeClaudeCode, readFakeClaudeCalls } from '#test-support/fake-claude-code.ts';
import { createFakeOpencodeRecord } from '#test-support/fake-opencode-calls.ts';
import { createScriptedConfirmation, createTestSettings } from '#test-support/fakes.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import {
  connectClaudeSubscription,
  createClaudeConnectionState,
  disconnectClaudeSubscription,
  fetchClaudeSubscription,
} from './claude-subscription.ts';
import { fetchProviderEnvironment } from './provider-accounts.ts';

type ClaudeCodeState = 'missing' | 'signed-out' | 'signed-in' | 'signed-in-with-api-key';

const CLAUDE_AGENT_SIGN_IN = {
  id: 'claude-agent',
  name: 'Claude Agent',
  connections: [{ type: 'credential', id: 'cred_claude', label: 'Claude Agent', method: 'external' }],
};

function setUpClaudeSubscription({
  claudeCode,
  opencodeAccounts = [],
  confirmationAnswers = [],
  opencodeBinaryPath = path.join(FAKE_BIN_DIRECTORY, 'opencode'),
  variables = {},
  opencodeVariables = {},
}: {
  claudeCode: ClaudeCodeState;
  opencodeAccounts?: unknown[];
  confirmationAnswers?: boolean[];
  opencodeBinaryPath?: string;
  variables?: Record<string, string>;
  opencodeVariables?: Record<string, string>;
}) {
  const homedir = createTemporaryDirectory();
  const accountsPath = path.join(homedir, 'opencode-accounts.json');
  fs.writeFileSync(accountsPath, JSON.stringify(opencodeAccounts));
  const claudeExecutable =
    claudeCode === 'missing'
      ? null
      : createFakeClaudeCode(createTemporaryDirectory(), {
          isSignedIn: claudeCode !== 'signed-out',
          ...(claudeCode === 'signed-in-with-api-key' && { authMethod: 'api_key', plan: null }),
        });
  const settings = createTestSettings(homedir);
  const record = createFakeOpencodeRecord();
  const claude = createClaudeCli({ homedir, installerUrl: CLAUDE_INSTALLER_URL, findExecutable: () => claudeExecutable });
  const opencode = createOpencodeCli({
    binaryPath: opencodeBinaryPath,
    homedir,
    environment: () => ({
      ...fetchProviderEnvironment({ settings, claude }),
      DEVAIM_FAKE_OPENCODE_ACCOUNTS: accountsPath,
      DEVAIM_FAKE_OPENCODE_RECORD: record.recordPath,
      ...opencodeVariables,
    }),
  });
  return {
    settings,
    claudeExecutable,
    readOpencodeCalls: record.readCalls,
    dependencies: {
      variables,
      claudeConnection: createClaudeConnectionState(),
      claude,
      opencode,
      confirmation: createScriptedConfirmation(confirmationAnswers),
    },
    readOpencodeAccounts: () => JSON.parse(fs.readFileSync(accountsPath, 'utf8')) as Array<{ id: string }>,
  };
}

describe('fetchClaudeSubscription', () => {
  itParam(
    '${value.label}',
    [
      {
        claudeCode: 'missing',
        label: 'offers to install Claude Code when devaim finds none',
        opencodeAccounts: [],
        expected: { state: 'not-connected', plan: null, offeredSteps: ['install'] },
      },
      {
        claudeCode: 'signed-out',
        label: 'offers to sign in when Claude Code is signed out',
        opencodeAccounts: [],
        expected: { state: 'not-connected', plan: null, offeredSteps: ['sign-in'] },
      },
      {
        claudeCode: 'signed-in',
        label: 'gives the plan and offers to connect OpenCode when Claude Code is signed in',
        opencodeAccounts: [],
        expected: { state: 'not-connected', plan: 'max', offeredSteps: ['connect'] },
      },
      {
        claudeCode: 'signed-in-with-api-key',
        label: 'offers to sign in with a Claude plan when Claude Code uses an API key',
        opencodeAccounts: [],
        expected: { state: 'not-connected', plan: null, offeredSteps: ['sign-in'] },
      },
      {
        claudeCode: 'signed-in',
        label: 'is ready when OpenCode holds the Claude Code login',
        opencodeAccounts: [CLAUDE_AGENT_SIGN_IN],
        expected: { state: 'connected', plan: 'max', offeredSteps: [] },
      },
    ] as const,
    async ({ claudeCode, opencodeAccounts, expected }) => {
      const { dependencies } = setUpClaudeSubscription({ claudeCode, opencodeAccounts: [...opencodeAccounts] });

      const setup = await fetchClaudeSubscription(dependencies);

      assert.deepEqual(
        {
          state: setup.state,
          plan: setup.plan,
          offeredSteps: setup.steps.filter((step) => step.isActionOffered).map((step) => step.kind),
        },
        expected,
      );
    },
  );
});

describe('fetchClaudeSubscription when the environment of devaim holds a Claude API key', () => {
  it('says that Claude Code bills that key instead of the plan', async () => {
    const { dependencies } = setUpClaudeSubscription({
      claudeCode: 'signed-in',
      opencodeAccounts: [CLAUDE_AGENT_SIGN_IN],
      variables: { ANTHROPIC_API_KEY: 'sk-ant-api03-from-the-shell' },
    });

    const setup = await fetchClaudeSubscription(dependencies);

    assert.equal(setup.planOverridingVariable, 'ANTHROPIC_API_KEY');
  });
});

describe('fetchClaudeSubscription when OpenCode cannot list its sign-ins', () => {
  it('still shows the steps of Claude Code, with OpenCode not connected', async () => {
    const { dependencies } = setUpClaudeSubscription({
      claudeCode: 'signed-in',
      opencodeBinaryPath: path.join(createTemporaryDirectory(), 'missing-opencode'),
    });

    const setup = await fetchClaudeSubscription(dependencies);

    assert.deepEqual(
      setup.steps.map(({ kind, isDone }) => ({ kind, isDone })),
      [
        { kind: 'install', isDone: true },
        { kind: 'sign-in', isDone: true },
        { kind: 'connect', isDone: false },
      ],
    );
  });
});

describe('connectClaudeSubscription', () => {
  it('connects OpenCode to the Claude Code login, and OpenCode then lists the Claude models', async () => {
    const { dependencies } = setUpClaudeSubscription({ claudeCode: 'signed-in' });

    const setup = await connectClaudeSubscription(dependencies);

    const claudeModelIds = (await dependencies.opencode.listModels('{}'))
      .filter((model) => model.providerId === 'claude-agent')
      .map((model) => model.id);
    assert.deepEqual(
      { state: setup.state, claudeModelIds },
      { state: 'connected', claudeModelIds: ['claude-agent/haiku', 'claude-agent/opus', 'claude-agent/sonnet'] },
    );
  });

  it('keeps a saved Claude API key away from the claude that OpenCode starts, so the plan pays', async () => {
    const { dependencies, settings, claudeExecutable } = setUpClaudeSubscription({ claudeCode: 'signed-in' });
    settings.saveProviderKey('anthropic', 'sk-ant-api03-saved-key-0123456789');

    await connectClaudeSubscription(dependencies);

    const calls = readFakeClaudeCalls(claudeExecutable ?? '');
    assert.deepEqual(
      { hasRun: calls.length > 0, callsWithKey: calls.filter((call) => call.hasAnthropicApiKey) },
      { hasRun: true, callsWithKey: [] },
    );
  });

  it('makes one connection when Connect is asked again while OpenCode checks the login', async () => {
    const { dependencies, readOpencodeCalls } = setUpClaudeSubscription({ claudeCode: 'signed-in' });

    const setups = await Promise.all([connectClaudeSubscription(dependencies), connectClaudeSubscription(dependencies)]);

    assert.deepEqual(
      {
        states: setups.map(({ state }) => state),
        connections: readOpencodeCalls().filter(([method, route]) => method === 'POST' && route?.endsWith('/connect/external')).length,
      },
      { states: ['connected', 'connected'], connections: 1 },
    );
  });

  it('says that the connection runs while OpenCode checks the login', async () => {
    const { dependencies } = setUpClaudeSubscription({ claudeCode: 'signed-in' });
    const connecting = connectClaudeSubscription(dependencies);

    const setup = await fetchClaudeSubscription(dependencies);

    await connecting;
    assert.deepEqual({ isConnecting: setup.isConnecting, state: setup.state }, { isConnecting: true, state: 'not-connected' });
  });

  it('keeps the problem of a failed connection for the next look at the card', async () => {
    const { dependencies } = setUpClaudeSubscription({ claudeCode: 'signed-out' });
    await connectClaudeSubscription(dependencies).catch(() => {});

    const setup = await fetchClaudeSubscription(dependencies);

    assert.equal(
      setup.connectProblem?.key,
      'Claude Code is not signed in for OpenCode. Click Sign in under Claude subscription, then Connect. OpenCode said: {problem}',
    );
  });

  it('leaves OpenCode without the login, and says why, when OpenCode stops answering while it lists the models', async () => {
    const { dependencies, readOpencodeAccounts } = setUpClaudeSubscription({
      claudeCode: 'signed-in',
      opencodeVariables: { DEVAIM_FAKE_OPENCODE_STALLED_ROUTE: 'GET /api/model' },
    });

    const act = () => connectClaudeSubscription(dependencies);

    await assert.rejects(
      act,
      (error: unknown) =>
        error instanceof UserFacingError && error.text.key === 'OpenCode stopped before it listed the Claude models: {error}',
    );
    assert.deepEqual(readOpencodeAccounts(), []);
  });

  it('says why and leaves OpenCode without the login when OpenCode cannot use it', async () => {
    const { dependencies, readOpencodeAccounts } = setUpClaudeSubscription({ claudeCode: 'signed-out' });

    const act = () => connectClaudeSubscription(dependencies);

    await assert.rejects(
      act,
      (error: unknown) =>
        error instanceof UserFacingError &&
        error.text.key ===
          'Claude Code is not signed in for OpenCode. Click Sign in under Claude subscription, then Connect. OpenCode said: {problem}' &&
        error.text.params.problem === 'Claude Code is not logged in. Run `claude auth login` in a terminal.',
    );
    assert.deepEqual(readOpencodeAccounts(), []);
  });
});

describe('disconnectClaudeSubscription', () => {
  itParam(
    '${value.label}',
    [
      {
        label: 'takes the login out of OpenCode once the user confirms',
        isConfirmed: true,
        expected: { state: 'not-connected', accountIds: [] },
      },
      {
        label: 'keeps OpenCode connected when the user cancels',
        isConfirmed: false,
        expected: { state: 'connected', accountIds: ['claude-agent'] },
      },
    ],
    async ({ isConfirmed, expected }) => {
      const { dependencies, readOpencodeAccounts } = setUpClaudeSubscription({
        claudeCode: 'signed-in',
        opencodeAccounts: [CLAUDE_AGENT_SIGN_IN],
        confirmationAnswers: [isConfirmed],
      });

      const setup = await disconnectClaudeSubscription(dependencies);

      assert.deepEqual({ state: setup.state, accountIds: readOpencodeAccounts().map(({ id }) => id) }, expected);
    },
  );

  it('keeps Claude Code signed in', async () => {
    const { dependencies } = setUpClaudeSubscription({
      claudeCode: 'signed-in',
      opencodeAccounts: [CLAUDE_AGENT_SIGN_IN],
      confirmationAnswers: [true],
    });

    await disconnectClaudeSubscription(dependencies);

    assert.equal((await dependencies.claude.fetchAccount()).isLoggedIn, true);
  });
});
