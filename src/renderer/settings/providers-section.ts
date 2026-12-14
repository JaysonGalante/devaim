import { devaim } from '#renderer/shared/api.ts';
import { type Child, buildButton, buildCard, buildPill, buildSwitch, h, renderLoaded } from '#renderer/shared/dom.ts';
import { formatError, translateText } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import { createInlineTerminal } from '#renderer/shared/inline-terminal.ts';
import { fetchModels } from '#renderer/shared/model-catalog.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { ClaudeSubscriptionSetup, ModelProvider, ModelProviderList, ProviderConnectMethod, VertexStatus } from '#shared/contract';
import { buildClaudeSubscriptionCard } from './claude-subscription-card.ts';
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
    label: t('OpenCode free models'),
    hint: t(
      'They appear in every model list, and OpenCode may pick one when a project uses the OpenCode default. They send your prompts to third parties: do not use them with company data.',
    ),
    checked: context.getSettings().areFreeModelsEnabled,
    onChange: saveFreeModels,
  });
  const errorArea = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const warningArea = h('p', { class: 'banner banner-inline', role: 'status', hidden: true });
  const grid = h('div', { class: 'provider-grid' });
  const vertexTerminal = createInlineTerminal({ onExit: refresh });
  const claudeSubscriptionTerminal = createInlineTerminal({ onExit: refresh });
  const providerTerminal = createInlineTerminal({ onExit: refresh });
  const element = h(
    'div',
    { class: 'settings-section' },
    h('h2', { class: 'settings-section-title' }, t('Model providers')),
    h('p', { class: 'muted' }, t('The agents run with OpenCode. Connect a provider to use its models, then pick a model in each project.')),
    freeModelsSwitch,
    freeModelsError,
    vertexArea,
    vertexError,
    vertexTerminal.element,
    claudeSubscriptionArea,
    claudeSubscriptionError,
    claudeSubscriptionStatus,
    claudeSubscriptionTerminal.element,
    h('h3', { class: 'settings-subtitle' }, t('Other providers')),
    errorArea,
    warningArea,
    grid,
    providerTerminal.element,
  );
  showFreeModelsWarning(context.getSettings().areFreeModelsEnabled);
  return { element, onShow: refresh };

  function refresh(): void {
    renderLoaded(vertexArea, () => devaim.fetchVertexStatus(), buildVertexCard);
    loadClaudeSubscription(() => devaim.fetchClaudeSubscription());
    loadProviders(() => devaim.listModelProviders());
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
      freeModelsError.textContent = formatError(error);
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
      label: t('Claude subscription'),
      errorArea: claudeSubscriptionError,
      onToggled: () => card.replaceWith(buildClaudeCard(setup)),
    });
    const card = buildClaudeSubscriptionCard(
      setup,
      { isOn, providerSwitch },
      {
        install: () =>
          claudeSubscriptionTerminal.run(
            'claude-install',
            t('devaim installs Claude Code with the installer of Anthropic. It takes a minute.'),
          ),
        signIn: () =>
          claudeSubscriptionTerminal.run(
            'claude-login',
            t('Your browser opens. Sign in with the Claude account of your plan, then come back here.'),
          ),
        connect: async () => {
          claudeSubscriptionStatus.textContent = t(
            'OpenCode checks your Claude Code login and loads the Claude models. It can take a minute.',
          );
          try {
            showChangedClaudeSubscription(await devaim.connectClaudeSubscription(), t('Connected'));
          } catch (error) {
            claudeSubscriptionStatus.textContent = '';
            throw error;
          }
        },
        disconnect: async () => {
          const setup = await devaim.disconnectClaudeSubscription();
          if (!setup.canDisconnect) showChangedClaudeSubscription(setup, t('Disconnected'));
        },
        openAccounts: () => context.openSection('accounts'),
      },
    );
    return card;
  }

  function showChangedClaudeSubscription(setup: ClaudeSubscriptionSetup, announcement: string): void {
    claudeSubscriptionStatus.textContent = announcement;
    loadClaudeSubscription(async () => setup).then(() => claudeSubscriptionArea.querySelector<HTMLElement>('.card-title')?.focus());
    loadProviders(() => devaim.listModelProviders());
    fetchModels({ refresh: true }).catch(() => {});
  }

  function buildVertexCard(status: VertexStatus): HTMLElement {
    const isConnected = status.isSignedIn && Boolean(status.projectId);
    const isOn = isProviderOn(context, VERTEX_PROVIDER_ID);
    const card = buildCard(
      {
        title: t('Vertex AI'),
        actions: [
          isConnected ? buildPill(t('Connected'), 'success') : isOn ? buildPill(t('Recommended'), 'accent') : null,
          isOn ? null : buildOffPill(),
          buildProviderSwitch(context, {
            providerId: VERTEX_PROVIDER_ID,
            label: t('Vertex AI'),
            errorArea: vertexError,
            onToggled: () => card.replaceWith(buildVertexCard(status)),
          }),
        ],
      },
      h(
        'p',
        { class: 'field-hint' },
        t('Claude and Gemini through your company Google Cloud project. You sign in with your Google account: there is no key to copy.'),
      ),
      h(
        'ol',
        { class: 'setup-steps' },
        buildStep({
          isDone: status.isGcloudInstalled,
          title: t('Install the Google Cloud CLI'),
          action: status.isGcloudInstalled
            ? null
            : buildButton(
                t('Install'),
                () =>
                  vertexTerminal.run(
                    'gcloud-install',
                    t('devaim installs the Google Cloud CLI. It takes a few minutes, and may ask for your password.'),
                  ),
                { disabled: !isOn },
              ),
        }),
        buildStep({
          isDone: status.isSignedIn,
          title: t('Sign in with your Google account'),
          action: status.isGcloudInstalled
            ? buildButton(
                status.isSignedIn ? t('Sign in again') : t('Sign in with Google'),
                () =>
                  vertexTerminal.run(
                    'gcloud-login',
                    t('Your browser opens. Sign in with your company Google account, then come back here.'),
                  ),
                { disabled: !isOn },
              )
            : null,
        }),
        buildStep({
          isDone: Boolean(status.projectId),
          title: t('Choose the Google Cloud project'),
          action: buildVertexForm(status, { isOn }),
        }),
      ),
      h(
        'p',
        { class: 'field-hint' },
        t('Your account needs the Vertex AI User role on the project, and the models must be turned on in Model Garden.'),
      ),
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
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, t('Project ID')), projectInput),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, t('Region')), locationInput),
      buildButton(t('Save'), () => {}, { type: 'submit', disabled: !isOn }),
    );
  }

  function loadProviders(load: () => Promise<ModelProviderList>): void {
    renderLoaded(grid, load, ({ providers, warning }) => {
      warningArea.textContent = warning ? translateText(warning) : '';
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
        buildPill(provider.connection ? t(provider.connection) : t('Not connected'), provider.connection ? 'success' : 'neutral'),
        isOn ? null : buildOffPill(),
      ),
      provider.hint ? h('p', { class: 'field-hint' }, t(provider.hint)) : null,
      h(
        'div',
        { class: 'card-actions' },
        buildConnectActions(provider, { isOn }),
        provider.canLogOut
          ? buildButton(t('Disconnect'), () => runProviderAction(() => devaim.logOutOfProvider(provider.id)), { variant: 'quiet' })
          : null,
      ),
    );
    return card;
  }

  function buildConnectActions(provider: ModelProvider, { isOn }: { isOn: boolean }): Child[] {
    if (provider.connectMethod === 'browser-sign-in') {
      return [
        buildButton(
          provider.connection ? t('Sign in again') : t('Sign in'),
          () =>
            providerTerminal.run(
              'provider-login',
              provider.hint ? t(provider.hint) : t('Pick {provider} in the list.', { provider: provider.label }),
            ),
          { disabled: !isOn },
        ),
      ];
    }
    if (provider.connectMethod === 'openrouter-sign-in') {
      const button = buildButton(
        provider.connection ? t('Sign in again') : t('Sign in with OpenRouter'),
        () => {
          button.disabled = true;
          button.textContent = t('Waiting for your browser…');
          runProviderAction(() => devaim.signInToOpenRouter());
        },
        { disabled: !isOn },
      );
      return [button];
    }
    if (provider.connectMethod === 'api-key') {
      return [
        provider.keyPageUrl ? buildButton(t('Get a key'), () => devaim.openExternal(provider.keyPageUrl ?? ''), { disabled: !isOn }) : null,
        buildButton(t('Paste key from clipboard'), () => runProviderAction(() => devaim.saveProviderKeyFromClipboard(provider.id)), {
          disabled: !isOn,
        }),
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
      errorArea.textContent = formatError(error);
      errorArea.hidden = false;
      loadProviders(() => devaim.listModelProviders());
    }
  }
}

function buildStep({ isDone, title, action }: { isDone: boolean; title: string; action: Child }): HTMLLIElement {
  return h(
    'li',
    { class: `setup-step${isDone ? ' is-done' : ''}` },
    h('span', { class: 'setup-step-title' }, title, isDone ? h('span', { class: 'visually-hidden' }, ` (${t('done')})`) : null),
    action,
  );
}
