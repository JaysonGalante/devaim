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
      h('h3', { class: 'card-title', tabindex: '-1' }, t('Claude subscription')),
      h('span', { class: 'muted' }, 'Anthropic'),
      buildStatePill(setup.state),
      isOn ? null : buildOffPill(),
      providerSwitch,
    ),
    h(
      'p',
      { class: 'field-hint' },
      t('Claude Pro, Max or Ultra through your Claude Code login. The usage of the agents counts against your Claude plan.'),
    ),
    setup.planOverridingVariable
      ? h(
          'p',
          { class: 'banner banner-inline' },
          t('{variable} is set: Claude Code bills that key instead of your plan.', { variable: setup.planOverridingVariable }),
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
      t('devaim stores no Claude token: the login stays in Claude Code.'),
      ' ',
      h('button', { class: 'link-button', type: 'button', onClick: () => actions.openAccounts() }, t('Log out of Claude Code in Accounts')),
    ),
    setup.canDisconnect && !setup.isConnecting
      ? h(
          'div',
          { class: 'card-actions' },
          buildButton(t('Disconnect'), () => actions.disconnect().catch(showError), { variant: 'quiet' }),
        )
      : null,
  );

  function buildStepAction(step: ClaudeSubscriptionStep): Child {
    if (step.kind === 'sign-in' && setup.isSignedInWithoutPlan)
      return [
        h('span', { class: 'muted' }, t('Claude Code is not signed in with a Claude plan.')),
        buildButton(t('Sign in'), () => actions.signIn(), { disabled: !isOn }),
      ];
    if (step.kind === 'sign-in' && step.isDone && setup.plan)
      return h('span', { class: 'muted' }, t('Plan: {plan}', { plan: capitalize(setup.plan) }));
    if (!step.isActionOffered) return null;
    if (step.kind === 'install') return buildButton(t('Install'), () => actions.install(), { disabled: !isOn });
    if (step.kind === 'sign-in') return buildButton(t('Sign in'), () => actions.signIn(), { disabled: !isOn });
    const button = buildButton(t('Connect'), () => connect(button), { disabled: !isOn });
    if (setup.isConnecting) connect(button);
    return button;
  }

  async function connect(button: HTMLButtonElement): Promise<void> {
    button.disabled = true;
    button.textContent = t('Connecting…');
    errorText.hidden = true;
    progressText.textContent = t('OpenCode checks your Claude Code login and loads the Claude models. It can take a minute.');
    progressText.hidden = false;
    try {
      await actions.connect();
    } catch (error) {
      showError(error);
      progressText.hidden = true;
      button.disabled = false;
      button.textContent = t('Connect');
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
      step.isDone ? h('span', { class: 'visually-hidden' }, ` (${t('done')})`) : null,
    ),
    action,
  );
}

function describeStep(kind: ClaudeSubscriptionStep['kind']): string {
  if (kind === 'install') return t('Install Claude Code');
  if (kind === 'sign-in') return t('Sign in to Claude Code');
  return t('Connect the agents to Claude Code');
}

function buildStatePill(state: ClaudeSubscriptionSetup['state']): HTMLSpanElement {
  if (state === 'connected') return buildPill(t('Connected'), 'success');
  if (state === 'signed-out') return buildPill(t('Signed out'), 'warning');
  return buildPill(t('Not connected'), 'neutral');
}
