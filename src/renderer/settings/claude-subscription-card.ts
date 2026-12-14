import { type Child, buildButton, buildPill, h } from '#renderer/shared/dom.ts';
import { capitalize, formatError, translateText } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import type { ClaudeSubscriptionSetup, ClaudeSubscriptionStep } from '#shared/contract';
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
  const errorText = h(
    'p',
    { class: 'form-error', role: 'alert', hidden: !setup.connectProblem },
    setup.connectProblem ? translateText(setup.connectProblem) : '',
  );
  const progressText = h('p', { class: 'field-hint', hidden: true });
  return h(
    'article',
    { class: 'card' },
    h(
      'div',
      { class: 'card-header' },
      h('h3', { class: 'card-title', tabindex: '-1' }, t('domain.providers.claudeAgent.label')),
      h('span', { class: 'muted' }, 'Anthropic'),
      buildStatePill(setup.state),
      isOn ? null : buildOffPill(),
      providerSwitch,
    ),
    h('p', { class: 'field-hint' }, t('settings.claudeSubscription.description')),
    setup.planOverridingVariable
      ? h(
          'p',
          { class: 'banner banner-inline' },
          t('settings.claudeSubscription.apiKeyOverride', { variable: setup.planOverridingVariable }),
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
      t('settings.claudeSubscription.tokenHint'),
      ' ',
      h(
        'button',
        { class: 'link-button', type: 'button', onClick: () => actions.openAccounts() },
        t('settings.claudeSubscription.logOutInAccounts'),
      ),
    ),
    setup.canDisconnect && !setup.isConnecting
      ? h(
          'div',
          { class: 'card-actions' },
          buildButton(t('settings.claudeSubscription.disconnect'), () => actions.disconnect().catch(showError), { variant: 'quiet' }),
        )
      : null,
  );

  function buildStepAction(step: ClaudeSubscriptionStep): Child {
    if (step.kind === 'sign-in' && setup.isSignedInWithoutPlan)
      return [
        h('span', { class: 'muted' }, t('settings.claudeSubscription.noPlan')),
        buildButton(t('settings.claudeSubscription.signIn'), () => actions.signIn(), { disabled: !isOn }),
      ];
    if (step.kind === 'sign-in' && step.isDone && setup.plan)
      return h('span', { class: 'muted' }, t('settings.claudeSubscription.plan', { plan: capitalize(setup.plan) }));
    if (!step.isActionOffered) return null;
    if (step.kind === 'install') return buildButton(t('settings.claudeSubscription.install'), () => actions.install(), { disabled: !isOn });
    if (step.kind === 'sign-in') return buildButton(t('settings.claudeSubscription.signIn'), () => actions.signIn(), { disabled: !isOn });
    const button = buildButton(t('settings.claudeSubscription.connect'), () => connect(button), { disabled: !isOn });
    if (setup.isConnecting) connect(button);
    return button;
  }

  async function connect(button: HTMLButtonElement): Promise<void> {
    button.disabled = true;
    button.textContent = t('settings.claudeSubscription.connecting');
    errorText.hidden = true;
    progressText.textContent = t('settings.claudeSubscription.connectingHint');
    progressText.hidden = false;
    try {
      await actions.connect();
    } catch (error) {
      showError(error);
      progressText.hidden = true;
      button.disabled = false;
      button.textContent = t('settings.claudeSubscription.connect');
    }
  }

  function showError(error: unknown): void {
    errorText.textContent = formatError(error);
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
      step.isDone ? h('span', { class: 'visually-hidden' }, ` (${t('settings.claudeSubscription.done')})`) : null,
    ),
    action,
  );
}

function describeStep(kind: ClaudeSubscriptionStep['kind']): string {
  if (kind === 'install') return t('settings.claudeSubscription.installStep');
  if (kind === 'sign-in') return t('settings.claudeSubscription.signInStep');
  return t('settings.claudeSubscription.connectStep');
}

function buildStatePill(state: ClaudeSubscriptionSetup['state']): HTMLSpanElement {
  if (state === 'connected') return buildPill(t('common.connected'), 'success');
  if (state === 'signed-out') return buildPill(t('settings.claudeSubscription.signedOut'), 'warning');
  return buildPill(t('common.notConnected'), 'neutral');
}
