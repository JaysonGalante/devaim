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
import { type MessageKey, type Text, text } from '#shared/i18n/text.ts';

// The ids of Vertex AI and of the Claude plan among the model providers: each has a card of its own, above the others.
export const VERTEX_PROVIDER_ID = 'google-vertex';
export const CLAUDE_AGENT_PROVIDER_ID = 'claude-agent';

// The name of Vertex AI, the same in every language.
export const VERTEX_LABEL = 'Vertex AI';

// The example in the field of the Google Cloud project, the same in every language.
export const VERTEX_PROJECT_EXAMPLE = 'my-company-ai';

// The ways to connect that have a card of their own, above the other providers.
const SETUP_CARD_METHODS: ReadonlySet<ProviderConnectMethod> = new Set(['google-cloud', 'claude-code']);

export interface ProviderPill {
  readonly label: Text;
  readonly tone: 'success' | 'accent' | 'neutral' | 'warning';
}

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

// What a button shows, and its name for screen readers: the label, then the provider. The cards have the same buttons.
export interface ButtonWords {
  readonly label: Text;
  readonly name: Text;
}

export interface ProviderButton extends ButtonWords {
  readonly action: ProviderAction;
  readonly isQuiet: boolean;
}

// Why the last change of a provider failed. The count is new at each failure, so that a screen reader says the reason
// again, even in the same words.
export interface ProviderFailure {
  readonly error: unknown;
  readonly count: number;
}

// A change of a provider that a button of its card started, while it runs.
export interface RunningAction {
  readonly providerId: string;
  readonly action: ProviderAction;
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
  readonly signIn: ButtonWords | null;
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

export function listRunningActions(running: readonly RunningAction[], providerId: string): ProviderAction[] {
  return running.filter((each) => each.providerId === providerId).map(({ action }) => action);
}

// Whether a provider is no longer connected, in the providers that a disconnection answers. The main process answers the
// same ones when the user does not confirm. An environment variable can still connect the provider once its key is gone.
// A provider that only OpenCode knows leaves the list. A list with a warning cannot tell: OpenCode did not list its
// sign-ins.
export function isDisconnected({ providers, warning }: ModelProviderList, providerId: string): boolean {
  return warning === null && !providers.some(({ id, connection }) => id === providerId && connection !== null);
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

export function describeProviderCard(provider: ModelProvider, isWaitingForBrowser: boolean): ProviderCardState {
  return {
    company: provider.company !== '' && provider.company !== provider.label ? provider.company : null,
    connection: provider.connection
      ? { label: text(provider.connection), tone: 'success' }
      : { label: text('common.notConnected'), tone: 'neutral' },
    buttons: [
      ...listConnectButtons(provider, isWaitingForBrowser),
      ...(provider.canLogOut
        ? [
            {
              action: 'disconnect',
              ...nameButton('settings.providers.disconnect', 'settings.providers.disconnectLabel', provider.label),
              isQuiet: true,
            } as const,
          ]
        : []),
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
    signIn: status.isGcloudInstalled ? describeGoogleSignIn(status.isSignedIn) : null,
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

function listConnectButtons(provider: ModelProvider, isWaitingForBrowser: boolean): ProviderButton[] {
  const { connectMethod, label } = provider;
  switch (connectMethod) {
    case 'browser-sign-in':
      return [{ action: 'sign-in', ...describeSignIn(provider), isQuiet: false }];
    case 'openrouter-sign-in':
      return [{ action: 'openrouter-sign-in', ...describeOpenRouterSignIn(provider, isWaitingForBrowser), isQuiet: false }];
    case 'api-key':
      return [
        { action: 'enter-key', ...nameButton('settings.providers.enterKey', 'settings.providers.enterKeyLabel', label), isQuiet: false },
        ...(provider.keyPageUrl
          ? [
              {
                action: 'get-key',
                ...nameButton('settings.providers.getKey', 'settings.providers.getKeyLabel', label),
                isQuiet: true,
              } as const,
            ]
          : []),
        { action: 'paste-key', ...nameButton('settings.providers.pasteKey', 'settings.providers.pasteKeyLabel', label), isQuiet: true },
      ];
    case 'google-cloud':
    case 'claude-code':
      return [];
    default:
      throw new UnreachableCaseError(connectMethod);
  }
}

function nameButton(label: MessageKey, name: MessageKey, provider: string): ButtonWords {
  return { label: text(label), name: text(name, { provider }) };
}

function describeSignIn({ label, connection }: ModelProvider): ButtonWords {
  return connection
    ? nameButton('settings.providers.signInAgain', 'settings.providers.signInAgainLabel', label)
    : nameButton('settings.providers.signIn', 'settings.providers.signInLabel', label);
}

// The label of the first sign-in already names OpenRouter.
function describeOpenRouterSignIn(provider: ModelProvider, isWaitingForBrowser: boolean): ButtonWords {
  if (isWaitingForBrowser)
    return nameButton('settings.providers.waitingForBrowser', 'settings.providers.waitingForBrowserLabel', provider.label);
  if (provider.connection) return describeSignIn(provider);
  return { label: text('settings.providers.signInWithOpenRouter'), name: text('settings.providers.signInWithOpenRouter') };
}

function describeGoogleSignIn(isSignedIn: boolean): ButtonWords {
  return isSignedIn
    ? nameButton('settings.providers.signInAgain', 'settings.providers.signInAgainLabel', VERTEX_LABEL)
    : nameButton('settings.providers.signInWithGoogle', 'settings.providers.signInWithGoogleLabel', VERTEX_LABEL);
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
