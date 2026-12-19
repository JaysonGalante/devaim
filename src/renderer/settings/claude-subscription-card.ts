import { type Child, buildButton, buildPill, h, setText } from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import { capitalize } from '#shared/capitalize.ts';
import type { ClaudeSubscriptionSetup, ClaudeSubscriptionStep } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { buildOffPill } from './provider-switch.ts';

export interface ClaudeSubscriptionActions {
  install(): void;
  signIn(): void;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  openAccounts(): void;
}

export function buildClaudeSubscriptionCard(
  setup: ClaudeSubscriptionSetup,
  { isOn, providerSwitch }: { isOn: boolean; providerSwitch: HTMLInputElement },
  actions: ClaudeSubscriptionActions,
): HTMLElement {
  const errorText = h('p', { class: 'form-error', role: 'alert', hidden: !setup.connectProblem }, setup.connectProblem ?? '');
  const progressText = h('p', { class: 'field-hint', hidden: true });
  return h(
    'article',
    { class: 'card' },
    h(
      'div',
      { class: 'card-header' },
      h('h3', { class: 'card-title', tabindex: '-1' }, text('domain.providers.claudeAgent.label')),
      h('span', { class: 'muted' }, 'Anthropic'),
      buildStatePill(setup.state),
      isOn ? null : buildOffPill(),
      providerSwitch,
    ),
    h('p', { class: 'field-hint' }, text('settings.claudeSubscription.description')),
    setup.planOverridingVariable
      ? h(
          'p',
          { class: 'banner banner-inline' },
          text('settings.claudeSubscription.apiKeyOverride', { variable: setup.planOverridingVariable }),
        )
      : null,
    h(
      'ol',
      { class: 'setup-steps' },
      setup.steps.map((step) => buildStep(step, buildStepAction(step))),
    ),
    progressText,
    errorText,
    h(
      'p',
      { class: 'field-hint' },
      text('settings.claudeSubscription.tokenHint'),
      ' ',
      h(
        'button',
        { class: 'link-button', type: 'button', onClick: () => actions.openAccounts() },
        text('settings.claudeSubscription.logOutInAccounts'),
      ),
    ),
    setup.canDisconnect && !setup.isConnecting
      ? h(
          'div',
          { class: 'card-actions' },
          buildButton(text('settings.claudeSubscription.disconnect'), () => actions.disconnect().catch(showError), { variant: 'quiet' }),
        )
      : null,
  );

  function buildStepAction(step: ClaudeSubscriptionStep): Child {
    if (step.kind === 'sign-in' && setup.isSignedInWithoutPlan)
      return [
        h('span', { class: 'muted' }, text('settings.claudeSubscription.noPlan')),
        buildButton(text('settings.claudeSubscription.signIn'), () => actions.signIn(), { disabled: !isOn }),
      ];
    if (step.kind === 'sign-in' && step.isDone && setup.plan)
      return h('span', { class: 'muted' }, text('settings.claudeSubscription.plan', { plan: capitalize(setup.plan) }));
    if (!step.isActionOffered) return null;
    if (step.kind === 'install')
      return buildButton(text('settings.claudeSubscription.install'), () => actions.install(), { disabled: !isOn });
    if (step.kind === 'sign-in')
      return buildButton(text('settings.claudeSubscription.signIn'), () => actions.signIn(), { disabled: !isOn });
    const button = buildButton(text('settings.claudeSubscription.connect'), () => connect(button), { disabled: !isOn });
    if (setup.isConnecting) connect(button);
    return button;
  }

  async function connect(button: HTMLButtonElement): Promise<void> {
    button.disabled = true;
    setText(button, text('settings.claudeSubscription.connecting'));
    errorText.hidden = true;
    setText(progressText, text('settings.claudeSubscription.connectingHint'));
    progressText.hidden = false;
    try {
      await actions.connect();
    } catch (error) {
      showError(error);
      progressText.hidden = true;
      button.disabled = false;
      setText(button, text('settings.claudeSubscription.connect'));
    }
  }

  function showError(error: unknown): void {
    setText(errorText, formatError(error));
    errorText.hidden = false;
  }
}

function buildStep(step: ClaudeSubscriptionStep, action: Child): HTMLLIElement {
  return h(
    'li',
    { class: `setup-step${step.isDone ? ' is-done' : ''}` },
    h(
      'span',
      { class: 'setup-step-title' },
      describeStep(step.kind),
      step.isDone ? h('span', { class: 'visually-hidden' }, ' (', text('settings.claudeSubscription.done'), ')') : null,
    ),
    action,
  );
}

function describeStep(kind: ClaudeSubscriptionStep['kind']): Text {
  if (kind === 'install') return text('settings.claudeSubscription.installStep');
  if (kind === 'sign-in') return text('settings.claudeSubscription.signInStep');
  return text('settings.claudeSubscription.connectStep');
}

function buildStatePill(state: ClaudeSubscriptionSetup['state']): HTMLSpanElement {
  if (state === 'connected') return buildPill(text('common.connected'), 'success');
  if (state === 'signed-out') return buildPill(text('settings.claudeSubscription.signedOut'), 'warning');
  return buildPill(text('common.notConnected'), 'neutral');
}
