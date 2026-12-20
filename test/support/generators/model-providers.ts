import type { ClaudeSubscriptionSetup, ModelProvider, VertexStatus } from '#shared/contract';
import { generateNumber } from './sequence.ts';

// A provider of the cards under Other providers, with a key to enter, not connected.
export function generateModelProvider(overrides: Partial<ModelProvider> = {}): ModelProvider {
  const number = generateNumber();
  return {
    id: `provider-${number}`,
    label: `Provider ${number}`,
    company: `Company ${number}`,
    connectMethod: 'api-key',
    hint: null,
    keyPageUrl: null,
    connection: null,
    canLogOut: false,
    ...overrides,
  };
}

// Vertex AI with the Google Cloud CLI installed, signed out, without a project.
export function generateVertexStatus(overrides: Partial<VertexStatus> = {}): VertexStatus {
  return { isGcloudInstalled: true, isSignedIn: false, projectId: '', location: 'us-east5', ...overrides };
}

// The Claude plan with Claude Code installed and signed in with a Max plan, not connected yet: Connect is offered.
export function generateClaudeSubscription(overrides: Partial<ClaudeSubscriptionSetup> = {}): ClaudeSubscriptionSetup {
  return {
    state: 'not-connected',
    isConnecting: false,
    connectProblem: null,
    plan: 'max',
    isSignedInWithoutPlan: false,
    planOverridingVariable: null,
    canDisconnect: false,
    steps: [
      { kind: 'install', isDone: true, isActionOffered: false },
      { kind: 'sign-in', isDone: true, isActionOffered: false },
      { kind: 'connect', isDone: false, isActionOffered: true },
    ],
    ...overrides,
  };
}
