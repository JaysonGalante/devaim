import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ClaudeSubscriptionStep } from '#shared/contract';
import { itParam } from '#test-support/it-param.ts';
import { buildClaudeSubscriptionSetup, describeConnectProblem } from './claude-subscription.ts';

type SetupState = Parameters<typeof buildClaudeSubscriptionSetup>[0];

const MISSING: SetupState = {
  isInstalled: false,
  isSignedIn: false,
  authMethod: null,
  plan: null,
  isConnected: false,
  isConnecting: false,
  connectProblem: null,
  variables: {},
};
const SIGNED_OUT: SetupState = { ...MISSING, isInstalled: true, authMethod: 'none' };
const SIGNED_IN: SetupState = { ...SIGNED_OUT, isSignedIn: true, authMethod: 'claude.ai', plan: 'max' };
const CONNECTED: SetupState = { ...SIGNED_IN, isConnected: true };

describe('buildClaudeSubscriptionSetup', () => {
  itParam<{ label: string; state: SetupState; expected: ClaudeSubscriptionStep[] }>(
    '${value.label}',
    [
      {
        label: 'offers only to install Claude Code when it is missing',
        state: MISSING,
        expected: [
          { kind: 'install', isDone: false, isActionOffered: true },
          { kind: 'sign-in', isDone: false, isActionOffered: false },
          { kind: 'connect', isDone: false, isActionOffered: false },
        ],
      },
      {
        label: 'offers to sign in once Claude Code is installed',
        state: SIGNED_OUT,
        expected: [
          { kind: 'install', isDone: true, isActionOffered: false },
          { kind: 'sign-in', isDone: false, isActionOffered: true },
          { kind: 'connect', isDone: false, isActionOffered: false },
        ],
      },
      {
        label: 'offers to connect OpenCode once signed in with a plan',
        state: SIGNED_IN,
        expected: [
          { kind: 'install', isDone: true, isActionOffered: false },
          { kind: 'sign-in', isDone: true, isActionOffered: false },
          { kind: 'connect', isDone: false, isActionOffered: true },
        ],
      },
      {
        label: 'leaves nothing to do once OpenCode holds the login',
        state: CONNECTED,
        expected: [
          { kind: 'install', isDone: true, isActionOffered: false },
          { kind: 'sign-in', isDone: true, isActionOffered: false },
          { kind: 'connect', isDone: true, isActionOffered: false },
        ],
      },
      {
        label: 'asks to sign in again when Claude Code was logged out after the connection',
        state: { ...CONNECTED, isSignedIn: false, authMethod: 'none', plan: null },
        expected: [
          { kind: 'install', isDone: true, isActionOffered: false },
          { kind: 'sign-in', isDone: false, isActionOffered: true },
          { kind: 'connect', isDone: true, isActionOffered: false },
        ],
      },
    ],
    ({ state, expected }) => {
      const setup = buildClaudeSubscriptionSetup(state);

      assert.deepEqual(setup.steps, expected);
    },
  );

  it('is connected with the plan once Claude Code is signed in to a plan and OpenCode holds the login', () => {
    const setup = buildClaudeSubscriptionSetup(CONNECTED);

    assert.deepEqual(
      { state: setup.state, plan: setup.plan, canDisconnect: setup.canDisconnect },
      { state: 'connected', plan: 'max', canDisconnect: true },
    );
  });

  it('shows a connection that OpenCode still checks as not done, and offers no Disconnect yet', () => {
    const setup = buildClaudeSubscriptionSetup({ ...CONNECTED, isConnecting: true });

    assert.deepEqual(
      { state: setup.state, isConnecting: setup.isConnecting, canDisconnect: setup.canDisconnect, connect: setup.steps[2] },
      {
        state: 'not-connected',
        isConnecting: true,
        canDisconnect: false,
        connect: { kind: 'connect', isDone: false, isActionOffered: true },
      },
    );
  });

  itParam(
    'shows ${value.expected} ${value.label}',
    [
      { label: 'before the connection', state: SIGNED_IN, expected: 'not-connected' },
      { label: 'once connected with a plan', state: CONNECTED, expected: 'connected' },
      {
        label: 'when Claude Code was logged out after the connection',
        state: { ...CONNECTED, isSignedIn: false, authMethod: 'none', plan: null },
        expected: 'signed-out',
      },
    ] as const,
    ({ state, expected }) => {
      const setup = buildClaudeSubscriptionSetup(state);

      assert.equal(setup.state, expected);
    },
  );

  itParam(
    '${value.label}',
    [
      { label: 'gives the problem of the last connection', isConnecting: false, expected: { key: 'Problem', params: {} } },
      { label: 'hides the problem of the last connection while a new one runs', isConnecting: true, expected: null },
    ],
    ({ isConnecting, expected }) => {
      const setup = buildClaudeSubscriptionSetup({ ...SIGNED_IN, isConnecting, connectProblem: { key: 'Problem', params: {} } });

      assert.deepEqual(setup.connectProblem, expected);
    },
  );

  itParam(
    'asks to sign in with a Claude plan when Claude Code is signed in ${value.label}',
    [
      { label: 'with an API key', authMethod: 'api_key', plan: null },
      { label: 'through a third-party provider', authMethod: 'third_party', plan: null },
      { label: 'to claude.ai without a plan', authMethod: 'claude.ai', plan: null },
    ],
    ({ authMethod, plan }) => {
      const setup = buildClaudeSubscriptionSetup({ ...CONNECTED, authMethod, plan });

      assert.deepEqual(
        { state: setup.state, isSignedInWithoutPlan: setup.isSignedInWithoutPlan, signIn: setup.steps[1] },
        { state: 'signed-out', isSignedInWithoutPlan: true, signIn: { kind: 'sign-in', isDone: false, isActionOffered: true } },
      );
    },
  );

  it('takes a long-lived token of a plan as a plan login', () => {
    const setup = buildClaudeSubscriptionSetup({ ...CONNECTED, authMethod: 'oauth_token', plan: 'pro' });

    assert.deepEqual(
      { state: setup.state, isSignedInWithoutPlan: setup.isSignedInWithoutPlan },
      { state: 'connected', isSignedInWithoutPlan: false },
    );
  });

  itParam(
    'warns that Claude Code bills ${value.expected} instead of the plan when it is set',
    [
      { variables: { ANTHROPIC_API_KEY: 'sk-ant-api03-from-the-shell' }, expected: 'ANTHROPIC_API_KEY' },
      { variables: { ANTHROPIC_AUTH_TOKEN: 'token-from-the-shell' }, expected: 'ANTHROPIC_AUTH_TOKEN' },
      { variables: { ANTHROPIC_API_KEY: '' }, expected: null },
    ],
    ({ variables, expected }) => {
      const setup = buildClaudeSubscriptionSetup({ ...CONNECTED, variables });

      assert.equal(setup.planOverridingVariable, expected);
    },
  );
});

describe('describeConnectProblem', () => {
  itParam(
    'points to ${value.button} when OpenCode says ${value.problem}',
    [
      {
        problem: 'Claude Code is not logged in. Run `claude auth login` in a terminal.',
        button: 'Sign in',
        expected:
          'Claude Code is not signed in for OpenCode. Click Sign in under Claude subscription, then Connect. OpenCode said: {problem}',
      },
      {
        problem: 'Claude Code is not installed. Install it, then run `claude auth login`.',
        button: 'Install',
        expected: 'OpenCode did not find Claude Code. Click Install under Claude subscription, then Connect. OpenCode said: {problem}',
      },
      {
        problem: 'claude did not start within 30 seconds',
        button: 'nothing',
        expected: 'OpenCode cannot use your Claude Code login: {problem}',
      },
    ],
    ({ problem, expected }) => {
      const description = describeConnectProblem(problem);

      assert.deepEqual(description, { key: expected, params: { problem } });
    },
  );
});
