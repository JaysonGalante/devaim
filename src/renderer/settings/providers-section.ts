import {
  connectClaudeSubscription,
  disconnectClaudeSubscription,
  logOutOfProvider,
  readClaudeSubscription,
  readModelProviders,
  readVertexStatus,
  saveProviderKeyFromClipboard,
  signInToOpenRouter,
} from '#renderer/agents/index.ts';
import { devaim } from '#renderer/shared/api.ts';
import { type Child, buildButton, buildCard, buildPill, buildSwitch, h, renderLoaded, setText } from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import { createInlineTerminal } from '#renderer/shared/inline-terminal.ts';
import { fetchModels } from '#renderer/shared/model-catalog.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import type { ClaudeSubscriptionSetup, ModelProvider, ModelProviderList, ProviderConnectMethod, VertexStatus } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { buildClaudeSubscriptionCard } from './claude-subscription-card.ts';
import { openApiKeyModal, openProviderSignInModal } from './provider-sign-in-modal.ts';
import { buildOffPill, buildProviderSwitch, isProviderOn } from './provider-switch.ts';
import type { SettingsContext } from './settings-context.ts';

const SETUP_CARD_METHODS = new Set<ProviderConnectMethod>(['google-cloud', 'claude-code']);
const VERTEX_PROVIDER_ID = 'google-vertex';
const CLAUDE_AGENT_PROVIDER_ID = 'claude-agent';

export function createProvidersSection(context: SettingsContext): Panel {
  const vertexArea = h('div');
  const claudeSubscriptionArea = h('div');
  const claudeSubscriptionStatus = h('p', { class: 'visually-hidden', role: 'status' });
  const freeModelsError = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const vertexError = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const claudeSubscriptionError = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const freeModelsSwitch = buildSwitch({
    id: 'free-models',
    label: text('settings.providers.freeModels'),
    hint: text('settings.providers.freeModelsHint'),
    checked: context.getSettings().areFreeModelsEnabled,
    onChange: saveFreeModels,
  });
  const errorArea = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const warningArea = h('p', { class: 'banner banner-inline', role: 'status', hidden: true });
  const grid = h('div', { class: 'provider-grid' });
  const vertexTerminal = createInlineTerminal({ onExit: refresh });
  const claudeSubscriptionTerminal = createInlineTerminal({ onExit: refresh });
  const element = h(
    'div',
    { class: 'settings-section' },
    h('h2', { class: 'settings-section-title' }, text('settings.providers.title')),
    h('p', { class: 'muted' }, text('settings.providers.description')),
    freeModelsSwitch,
    freeModelsError,
    vertexArea,
    vertexError,
    vertexTerminal.element,
    claudeSubscriptionArea,
    claudeSubscriptionError,
    claudeSubscriptionStatus,
    claudeSubscriptionTerminal.element,
    h('h3', { class: 'settings-subtitle' }, text('settings.providers.otherProviders')),
    errorArea,
    warningArea,
    grid,
  );
  showFreeModelsWarning(context.getSettings().areFreeModelsEnabled);
  return { element, onShow: refresh };

  function refresh(): void {
    renderLoaded(vertexArea, () => readVertexStatus(windowData()), buildVertexCard);
    loadClaudeSubscription(() => readClaudeSubscription(windowData()));
    loadProviders(() => readModelProviders(windowData()));
    fetchModels({ refresh: true }).catch(() => {});
  }

  async function saveFreeModels(isChecked: boolean): Promise<void> {
    freeModelsError.hidden = true;
    showFreeModelsWarning(isChecked);
    try {
      await context.saveSettings({ areFreeModelsEnabled: isChecked });
      fetchModels({ refresh: true }).catch(() => {});
    } catch (error) {
      const input = freeModelsSwitch.querySelector('input');
      if (input) input.checked = !isChecked;
      showFreeModelsWarning(!isChecked);
      setText(freeModelsError, formatError(error));
      freeModelsError.hidden = false;
    }
  }

  function showFreeModelsWarning(areFreeModelsOn: boolean): void {
    freeModelsSwitch.classList.toggle('banner-inline', areFreeModelsOn);
  }

  function loadClaudeSubscription(load: () => Promise<ClaudeSubscriptionSetup>): Promise<void> {
    return renderLoaded(claudeSubscriptionArea, load, buildClaudeCard);
  }

  function buildClaudeCard(setup: ClaudeSubscriptionSetup): HTMLElement {
    const isOn = isProviderOn(context, CLAUDE_AGENT_PROVIDER_ID);
    const providerSwitch = buildProviderSwitch(context, {
      providerId: CLAUDE_AGENT_PROVIDER_ID,
      label: text('domain.providers.claudeAgent.label'),
      errorArea: claudeSubscriptionError,
      onToggled: () => card.replaceWith(buildClaudeCard(setup)),
    });
    const card = buildClaudeSubscriptionCard(
      setup,
      { isOn, providerSwitch },
      {
        install: () => claudeSubscriptionTerminal.run('claude-install', text('settings.providers.installingClaudeCode')),
        signIn: () => claudeSubscriptionTerminal.run('claude-login', text('settings.providers.claudeSignInSteps')),
        connect: async () => {
          setText(claudeSubscriptionStatus, text('settings.providers.connectingClaude'));
          try {
            showChangedClaudeSubscription(await connectClaudeSubscription(windowData()), text('common.connected'));
          } catch (error) {
            claudeSubscriptionStatus.textContent = '';
            throw error;
          }
        },
        disconnect: async () => {
          const setup = await disconnectClaudeSubscription(windowData());
          if (!setup.canDisconnect) showChangedClaudeSubscription(setup, text('settings.providers.disconnected'));
        },
        openAccounts: () => context.openSection('accounts'),
      },
    );
    return card;
  }

  function showChangedClaudeSubscription(setup: ClaudeSubscriptionSetup, announcement: Text | string): void {
    setText(claudeSubscriptionStatus, announcement);
    loadClaudeSubscription(async () => setup).then(() => claudeSubscriptionArea.querySelector<HTMLElement>('.card-title')?.focus());
    loadProviders(() => readModelProviders(windowData()));
    fetchModels({ refresh: true }).catch(() => {});
  }

  function buildVertexCard(status: VertexStatus): HTMLElement {
    const isConnected = status.isSignedIn && Boolean(status.projectId);
    const isOn = isProviderOn(context, VERTEX_PROVIDER_ID);
    const card = buildCard(
      {
        title: 'Vertex AI',
        actions: [
          isConnected
            ? buildPill(text('common.connected'), 'success')
            : isOn
              ? buildPill(text('settings.providers.recommended'), 'accent')
              : null,
          isOn ? null : buildOffPill(),
          buildProviderSwitch(context, {
            providerId: VERTEX_PROVIDER_ID,
            label: 'Vertex AI',
            errorArea: vertexError,
            onToggled: () => card.replaceWith(buildVertexCard(status)),
          }),
        ],
      },
      h('p', { class: 'field-hint' }, text('settings.providers.vertexDescription')),
      h(
        'ol',
        { class: 'setup-steps' },
        buildStep({
          isDone: status.isGcloudInstalled,
          title: text('settings.providers.installGoogleCloudCli'),
          action: status.isGcloudInstalled
            ? null
            : buildButton(
                text('settings.providers.install'),
                () => vertexTerminal.run('gcloud-install', text('settings.providers.installingGoogleCloudCli')),
                { disabled: !isOn },
              ),
        }),
        buildStep({
          isDone: status.isSignedIn,
          title: text('settings.providers.googleSignInTitle'),
          action: status.isGcloudInstalled
            ? buildButton(
                status.isSignedIn ? text('settings.providers.signInAgain') : text('settings.providers.signInWithGoogle'),
                () => vertexTerminal.run('gcloud-login', text('settings.providers.googleSignInSteps')),
                { disabled: !isOn },
              )
            : null,
        }),
        buildStep({
          isDone: Boolean(status.projectId),
          title: text('settings.providers.chooseProject'),
          action: buildVertexForm(status, { isOn }),
        }),
      ),
      h('p', { class: 'field-hint' }, text('settings.providers.vertexRoleHint')),
    );
    return card;
  }

  function buildVertexForm(status: VertexStatus, { isOn }: { isOn: boolean }): HTMLFormElement {
    const projectInput = h('input', {
      id: 'vertex-project',
      class: 'input mono',
      type: 'text',
      autocomplete: 'off',
      spellcheck: 'false',
      placeholder: 'my-company-ai',
      value: status.projectId,
      disabled: !isOn,
    });
    const locationInput = h('input', {
      id: 'vertex-location',
      class: 'input mono',
      type: 'text',
      autocomplete: 'off',
      spellcheck: 'false',
      value: status.location,
      disabled: !isOn,
    });
    return h(
      'form',
      {
        class: 'vertex-form',
        onSubmit: async (event: Event) => {
          event.preventDefault();
          await context.saveSettings({ vertexProjectId: projectInput.value.trim(), vertexLocation: locationInput.value.trim() });
          refresh();
        },
      },
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, text('settings.providers.projectId')), projectInput),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, text('settings.providers.region')), locationInput),
      buildButton(text('common.save'), () => {}, { type: 'submit', disabled: !isOn }),
    );
  }

  function loadProviders(load: () => Promise<ModelProviderList>): void {
    renderLoaded(grid, load, ({ providers, warning }) => {
      setText(warningArea, warning ?? '');
      warningArea.hidden = !warning;
      return providers.filter((provider) => !SETUP_CARD_METHODS.has(provider.connectMethod)).map(buildProviderCard);
    });
  }

  function buildProviderCard(provider: ModelProvider): HTMLElement {
    const isOn = isProviderOn(context, provider.id);
    const card = h(
      'article',
      { class: 'card provider-card' },
      h(
        'div',
        { class: 'card-header' },
        h('h3', { class: 'card-title' }, provider.label),
        provider.company && provider.company !== provider.label ? h('span', { class: 'muted provider-company' }, provider.company) : null,
        buildProviderSwitch(context, {
          providerId: provider.id,
          label: provider.label,
          errorArea,
          onToggled: () => card.replaceWith(buildProviderCard(provider)),
        }),
      ),
      h(
        'div',
        { class: 'label-row' },
        buildPill(
          provider.connection ? text(provider.connection) : text('common.notConnected'),
          provider.connection ? 'success' : 'neutral',
        ),
        isOn ? null : buildOffPill(),
      ),
      provider.hint ? h('p', { class: 'field-hint' }, text(provider.hint)) : null,
      h(
        'div',
        { class: 'card-actions' },
        buildConnectActions(provider, { isOn }),
        provider.canLogOut
          ? buildButton(text('settings.providers.disconnect'), () => runProviderAction(() => logOutOfProvider(windowData(), provider.id)), {
              variant: 'quiet',
            })
          : null,
      ),
    );
    return card;
  }

  function buildConnectActions(provider: ModelProvider, { isOn }: { isOn: boolean }): Child[] {
    if (provider.connectMethod === 'browser-sign-in') {
      return [
        buildButton(
          provider.connection ? text('settings.providers.signInAgain') : text('settings.providers.signIn'),
          async () => {
            if (await openProviderSignInModal(provider)) {
              errorArea.hidden = true;
              refresh();
            }
          },
          { disabled: !isOn },
        ),
      ];
    }
    if (provider.connectMethod === 'openrouter-sign-in') {
      const button = buildButton(
        provider.connection ? text('settings.providers.signInAgain') : text('settings.providers.signInWithOpenRouter'),
        () => {
          button.disabled = true;
          setText(button, text('settings.providers.waitingForBrowser'));
          runProviderAction(() => signInToOpenRouter(windowData()));
        },
        { disabled: !isOn },
      );
      return [button];
    }
    if (provider.connectMethod === 'api-key') {
      return [
        buildButton(
          text('settings.providers.enterKey'),
          async () => {
            const providerList = await openApiKeyModal(provider);
            if (!providerList) return;
            errorArea.hidden = true;
            loadProviders(async () => providerList);
            fetchModels({ refresh: true }).catch(() => {});
          },
          { disabled: !isOn },
        ),
        provider.keyPageUrl
          ? buildButton(text('settings.providers.getKey'), () => devaim.openExternal(provider.keyPageUrl ?? ''), {
              variant: 'quiet',
              disabled: !isOn,
            })
          : null,
        buildButton(
          text('settings.providers.pasteKey'),
          () => runProviderAction(() => saveProviderKeyFromClipboard(windowData(), provider.id)),
          {
            variant: 'quiet',
            disabled: !isOn,
          },
        ),
      ];
    }
    return [];
  }

  async function runProviderAction(action: () => Promise<ModelProviderList>): Promise<void> {
    errorArea.hidden = true;
    try {
      const providerList = await action();
      loadProviders(async () => providerList);
      fetchModels({ refresh: true }).catch(() => {});
    } catch (error) {
      setText(errorArea, formatError(error));
      errorArea.hidden = false;
      loadProviders(() => readModelProviders(windowData()));
    }
  }
}

function buildStep({ isDone, title, action }: { isDone: boolean; title: Text | string; action: Child }): HTMLLIElement {
  return h(
    'li',
    { class: `setup-step${isDone ? ' is-done' : ''}` },
    h(
      'span',
      { class: 'setup-step-title' },
      title,
      isDone ? h('span', { class: 'visually-hidden' }, ' (', text('settings.providers.done'), ')') : null,
    ),
    action,
  );
}
