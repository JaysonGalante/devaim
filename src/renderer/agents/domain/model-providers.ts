import { capitalize } from '#shared/capitalize.ts';
import type {
  ClaudeSubscriptionSetup,
  ClaudeSubscriptionStep,
  ClaudeSubscriptionStepKind,
  ModelProvider,
  ModelProviderList,
  ProviderConnectMethod,
  Settings,
  SettingsChanges,
  VertexStatus,
} from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';

// The ids of Vertex AI and of the Claude plan among the model providers: each has a card of its own, above the others.
export const VERTEX_PROVIDER_ID = 'google-vertex';
export const CLAUDE_AGENT_PROVIDER_ID = 'claude-agent';

// The example in the field of the Google Cloud project, the same in every language.
export const VERTEX_PROJECT_EXAMPLE = 'my-company-ai';

// The ways to connect that have a card of their own, above the other providers.
const SETUP_CARD_METHODS: ReadonlySet<ProviderConnectMethod> = new Set(['google-cloud', 'claude-code']);

export interface ProviderPill {
  readonly label: Text;
  readonly tone: 'success' | 'accent' | 'neutral' | 'warning';
}

// Where Settings → Model providers says why a change of a provider failed: under the card of Vertex AI, under the card
// of the Claude plan, or above the other providers.
export type ProviderArea = 'vertex' | 'claude' | 'others';

// Why the last change of each area failed, until a change of the area starts; null while none failed.
export type AreaErrors = Readonly<Record<ProviderArea, unknown>>;
// How many changes of each area failed, so that a screen reader says each failure, even in the same words.
export type AreaFailures = Readonly<Record<ProviderArea, number>>;

// What the switch of a provider shows, and whether its card shows it on. While its change is saved, the card shows the
// provider as before, as the old card was drawn again only once the save ended, and the switch shows the change.
export interface ProviderSwitchState {
  readonly isOn: boolean;
  readonly shownIsOn: boolean;
  readonly isSaving: boolean;
}

// A button of the card of a provider: what it does, and whether it is quiet. All but Disconnect wait for the provider
// to be turned on again.
export type ProviderAction = 'sign-in' | 'openrouter-sign-in' | 'enter-key' | 'get-key' | 'paste-key' | 'disconnect';

export interface ProviderButton {
  readonly action: ProviderAction;
  readonly label: Text;
  readonly isQuiet: boolean;
}

export interface ProviderCardState {
  // The company, unless the provider has its name, such as OpenRouter.
  readonly company: string | null;
  readonly connection: ProviderPill;
  readonly buttons: readonly ProviderButton[];
}

export interface VertexCardState {
  // Connected once signed in with a project; else recommended while it is on.
  readonly pill: ProviderPill | null;
  readonly isInstalled: boolean;
  readonly isSignedIn: boolean;
  readonly hasProject: boolean;
  // The button of the Google sign-in, once the Google Cloud CLI is installed.
  readonly signInLabel: Text | null;
}

// The Project ID and the Region of Vertex AI, as the form of its card shows them.
export interface VertexForm {
  readonly projectId: string;
  readonly location: string;
}

export type ClaudeStepButton = ClaudeSubscriptionStepKind;

export interface ClaudeStep {
  readonly kind: ClaudeSubscriptionStepKind;
  readonly title: Text;
  readonly isDone: boolean;
  // A line before the button, or in its place: the Claude plan, or that Claude Code is signed in without one.
  readonly note: Text | null;
  readonly button: ClaudeStepButton | null;
}

// The providers of the cards under Other providers.
export function listOtherProviders(list: ModelProviderList): ModelProvider[] {
  return list.providers.filter((provider) => !SETUP_CARD_METHODS.has(provider.connectMethod));
}

export function findProviderArea(providerId: string): ProviderArea {
  if (providerId === VERTEX_PROVIDER_ID) return 'vertex';
  if (providerId === CLAUDE_AGENT_PROVIDER_ID) return 'claude';
  return 'others';
}

// turnedOff holds the providers the settings turn off; switching, the value asked for each provider whose change is
// saved.
export function describeProviderSwitch(
  providerId: string,
  turnedOff: readonly string[],
  switching: ReadonlyMap<string, boolean>,
): ProviderSwitchState {
  const isSaved = !turnedOff.includes(providerId);
  const asked = switching.get(providerId);
  if (asked === undefined) return { isOn: isSaved, shownIsOn: isSaved, isSaving: false };
  return { isOn: !asked, shownIsOn: asked, isSaving: true };
}

export function describeProviderCard(provider: ModelProvider): ProviderCardState {
  return {
    company: provider.company !== '' && provider.company !== provider.label ? provider.company : null,
    connection: provider.connection
      ? { label: text(provider.connection), tone: 'success' }
      : { label: text('common.notConnected'), tone: 'neutral' },
    buttons: [
      ...listConnectButtons(provider),
      ...(provider.canLogOut ? [{ action: 'disconnect', label: text('settings.providers.disconnect'), isQuiet: true } as const] : []),
    ],
  };
}

export function describeVertex(status: VertexStatus, isOn: boolean): VertexCardState {
  const hasProject = status.projectId !== '';
  return {
    pill:
      status.isSignedIn && hasProject
        ? { label: text('common.connected'), tone: 'success' }
        : isOn
          ? { label: text('settings.providers.recommended'), tone: 'accent' }
          : null,
    isInstalled: status.isGcloudInstalled,
    isSignedIn: status.isSignedIn,
    hasProject,
    signInLabel: status.isGcloudInstalled
      ? text(status.isSignedIn ? 'settings.providers.signInAgain' : 'settings.providers.signInWithGoogle')
      : null,
  };
}

export function readVertexForm(settings: Settings): VertexForm {
  return { projectId: settings.vertexProjectId, location: settings.vertexLocation };
}

export function toVertexChanges(form: VertexForm): SettingsChanges {
  return { vertexProjectId: form.projectId.trim(), vertexLocation: form.location.trim() };
}

export function describeClaudeState(state: ClaudeSubscriptionSetup['state']): ProviderPill {
  switch (state) {
    case 'connected':
      return { label: text('common.connected'), tone: 'success' };
    case 'signed-out':
      return { label: text('settings.claudeSubscription.signedOut'), tone: 'warning' };
    case 'not-connected':
      return { label: text('common.notConnected'), tone: 'neutral' };
    default:
      throw new UnreachableCaseError(state);
  }
}

export function describeClaudeSteps(setup: ClaudeSubscriptionSetup): ClaudeStep[] {
  return setup.steps.map((step) => ({
    kind: step.kind,
    title: describeClaudeStepTitle(step.kind),
    isDone: step.isDone,
    ...describeClaudeStepAction(step, setup),
  }));
}

// Whether the card follows a connection the main process runs, as if the user pressed Connect: only while Connect is
// offered, as the old card did, which pressed the button it drew.
export function isConnectionToFollow(setup: ClaudeSubscriptionSetup): boolean {
  return setup.isConnecting && setup.steps.some((step) => step.kind === 'connect' && step.isActionOffered);
}

function listConnectButtons(provider: ModelProvider): ProviderButton[] {
  const { connectMethod } = provider;
  switch (connectMethod) {
    case 'browser-sign-in':
      return [
        {
          action: 'sign-in',
          label: text(provider.connection ? 'settings.providers.signInAgain' : 'settings.providers.signIn'),
          isQuiet: false,
        },
      ];
    case 'openrouter-sign-in':
      return [
        {
          action: 'openrouter-sign-in',
          label: text(provider.connection ? 'settings.providers.signInAgain' : 'settings.providers.signInWithOpenRouter'),
          isQuiet: false,
        },
      ];
    case 'api-key':
      return [
        { action: 'enter-key', label: text('settings.providers.enterKey'), isQuiet: false },
        ...(provider.keyPageUrl ? [{ action: 'get-key', label: text('settings.providers.getKey'), isQuiet: true } as const] : []),
        { action: 'paste-key', label: text('settings.providers.pasteKey'), isQuiet: true },
      ];
    case 'google-cloud':
    case 'claude-code':
      return [];
    default:
      throw new UnreachableCaseError(connectMethod);
  }
}

function describeClaudeStepTitle(kind: ClaudeSubscriptionStepKind): Text {
  switch (kind) {
    case 'install':
      return text('settings.claudeSubscription.installStep');
    case 'sign-in':
      return text('settings.claudeSubscription.signInStep');
    case 'connect':
      return text('settings.claudeSubscription.connectStep');
    default:
      throw new UnreachableCaseError(kind);
  }
}

function describeClaudeStepAction(step: ClaudeSubscriptionStep, setup: ClaudeSubscriptionSetup): Pick<ClaudeStep, 'note' | 'button'> {
  if (step.kind === 'sign-in' && setup.isSignedInWithoutPlan)
    return { note: text('settings.claudeSubscription.noPlan'), button: 'sign-in' };
  if (step.kind === 'sign-in' && step.isDone && setup.plan)
    return { note: text('settings.claudeSubscription.plan', { plan: capitalize(setup.plan) }), button: null };
  return { note: null, button: step.isActionOffered ? step.kind : null };
}
