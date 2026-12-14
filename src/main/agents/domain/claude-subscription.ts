import type { ClaudeSubscriptionSetup, ClaudeSubscriptionState } from '#shared/contract';
import { type TranslatableText, text } from '#shared/errors.ts';

export const CLAUDE_AGENT_PROVIDER_ID = 'claude-agent';
export const CLAUDE_LOGIN_METHOD_ID = 'claude-login';
const PLAN_OVERRIDING_VARIABLES = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'];
const PLAN_AUTH_METHODS = ['claude.ai', 'oauth_token'];
const SIGNED_OUT_PROBLEM = 'Claude Code is not logged in.';
const MISSING_PROBLEM = 'Claude Code is not installed.';

export function buildClaudeSubscriptionSetup({
  isInstalled,
  isSignedIn,
  authMethod,
  plan,
  isConnected,
  isConnecting,
  connectProblem,
  variables,
}: {
  isInstalled: boolean;
  isSignedIn: boolean;
  authMethod: string | null;
  plan: string | null;
  isConnected: boolean;
  isConnecting: boolean;
  connectProblem: TranslatableText | null;
  variables: Record<string, string | undefined>;
}): ClaudeSubscriptionSetup {
  const hasPlan = isSignedIn && PLAN_AUTH_METHODS.includes(authMethod ?? '') && Boolean(plan);
  const hasConnection = isConnected && !isConnecting;
  return {
    state: describeState({ hasPlan: isInstalled && hasPlan, hasConnection }),
    isConnecting,
    connectProblem: isConnecting ? null : connectProblem,
    plan: hasPlan ? plan : null,
    isSignedInWithoutPlan: isSignedIn && !hasPlan,
    planOverridingVariable: PLAN_OVERRIDING_VARIABLES.find((name) => Boolean(variables[name])) ?? null,
    canDisconnect: hasConnection,
    steps: [
      { kind: 'install', isDone: isInstalled, isActionOffered: !isInstalled },
      { kind: 'sign-in', isDone: hasPlan, isActionOffered: isInstalled && !hasPlan },
      { kind: 'connect', isDone: hasConnection, isActionOffered: hasPlan && !hasConnection },
    ],
  };
}

export function describeConnectProblem(problem: string): TranslatableText {
  if (problem.startsWith(SIGNED_OUT_PROBLEM))
    return text(
      'Claude Code is not signed in for OpenCode. Click Sign in under Claude subscription, then Connect. OpenCode said: {problem}',
      {
        problem,
      },
    );
  if (problem.startsWith(MISSING_PROBLEM))
    return text('OpenCode did not find Claude Code. Click Install under Claude subscription, then Connect. OpenCode said: {problem}', {
      problem,
    });
  return text('OpenCode cannot use your Claude Code login: {problem}', { problem });
}

function describeState({ hasPlan, hasConnection }: { hasPlan: boolean; hasConnection: boolean }): ClaudeSubscriptionState {
  if (!hasConnection) return 'not-connected';
  return hasPlan ? 'connected' : 'signed-out';
}
