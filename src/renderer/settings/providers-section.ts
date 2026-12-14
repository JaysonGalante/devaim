import { devaim } from '#renderer/shared/api.ts';
import { type Child, buildButton, buildCard, buildPill, h, renderLoaded, setChildren } from '#renderer/shared/dom.ts';
import { formatError, translateText } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import { createInlineTerminal } from '#renderer/shared/inline-terminal.ts';
import { fetchModels } from '#renderer/shared/model-catalog.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { ClaudeSubscriptionSetup, ModelProvider, ModelProviderList, ProviderConnectMethod, VertexStatus } from '#shared/contract';
import { buildClaudeSubscriptionCard } from './claude-subscription-card.ts';
import type { SettingsContext } from './settings-context.ts';

const SETUP_CARD_METHODS = new Set<ProviderConnectMethod>(['google-cloud', 'claude-code']);

export function createProvidersSection(context: SettingsContext): Panel {
  const vertexArea = h('div');
  const claudeSubscriptionArea = h('div');
  const claudeSubscriptionStatus = h('p', { class: 'visually-hidden', role: 'status' });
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
    h(
      'p',
      { class: 'banner banner-inline' },
      t(
        'With no provider connected, OpenCode uses free models. They send your prompts to third parties: do not use them with company data.',
      ),
    ),
    vertexArea,
    vertexTerminal.element,
    claudeSubscriptionArea,
    claudeSubscriptionStatus,
    claudeSubscriptionTerminal.element,
    h('h3', { class: 'settings-subtitle' }, t('Other providers')),
    errorArea,
    warningArea,
    grid,
    providerTerminal.element,
  );
  return { element, onShow: refresh };

  function refresh(): void {
    renderLoaded(vertexArea, () => devaim.fetchVertexStatus(), buildVertexCard);
    loadClaudeSubscription(() => devaim.fetchClaudeSubscription());
    loadProviders(() => devaim.listModelProviders());
    fetchModels({ refresh: true }).catch(() => {});
  }

  function loadClaudeSubscription(load: () => Promise<ClaudeSubscriptionSetup>): Promise<void> {
    return renderLoaded(claudeSubscriptionArea, load, (setup) =>
      buildClaudeSubscriptionCard(setup, {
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
      }),
    );
  }

  function showChangedClaudeSubscription(setup: ClaudeSubscriptionSetup, announcement: string): void {
    claudeSubscriptionStatus.textContent = announcement;
    loadClaudeSubscription(async () => setup).then(() => claudeSubscriptionArea.querySelector<HTMLElement>('.card-title')?.focus());
    loadProviders(() => devaim.listModelProviders());
    fetchModels({ refresh: true }).catch(() => {});
  }

  function buildVertexCard(status: VertexStatus): HTMLElement {
    const isConnected = status.isSignedIn && Boolean(status.projectId);
    return buildCard(
      {
        title: t('Vertex AI'),
        actions: [buildPill(isConnected ? t('Connected') : t('Recommended'), isConnected ? 'success' : 'accent')],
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
            : buildButton(t('Install'), () =>
                vertexTerminal.run(
                  'gcloud-install',
                  t('devaim installs the Google Cloud CLI. It takes a few minutes, and may ask for your password.'),
                ),
              ),
        }),
        buildStep({
          isDone: status.isSignedIn,
          title: t('Sign in with your Google account'),
          action: status.isGcloudInstalled
            ? buildButton(status.isSignedIn ? t('Sign in again') : t('Sign in with Google'), () =>
                vertexTerminal.run('gcloud-login', t('Your browser opens. Sign in with your company Google account, then come back here.')),
              )
            : null,
        }),
        buildStep({ isDone: Boolean(status.projectId), title: t('Choose the Google Cloud project'), action: buildVertexForm(status) }),
      ),
      h(
        'p',
        { class: 'field-hint' },
        t('Your account needs the Vertex AI User role on the project, and the models must be turned on in Model Garden.'),
      ),
    );
  }

  function buildVertexForm(status: VertexStatus): HTMLFormElement {
    const projectInput = h('input', {
      id: 'vertex-project',
      class: 'input mono',
      type: 'text',
      autocomplete: 'off',
      spellcheck: 'false',
      placeholder: 'my-company-ai',
      value: status.projectId,
    });
    const locationInput = h('input', {
      id: 'vertex-location',
      class: 'input mono',
      type: 'text',
      autocomplete: 'off',
      spellcheck: 'false',
      value: status.location,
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
      buildButton(t('Save'), () => {}, { type: 'submit' }),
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
    return h(
      'article',
      { class: 'card provider-card' },
      h(
        'div',
        { class: 'card-header' },
        h('h3', { class: 'card-title' }, provider.label),
        provider.company ? h('span', { class: 'muted' }, provider.company) : null,
      ),
      buildPill(provider.connection ? t(provider.connection) : t('Not connected'), provider.connection ? 'success' : 'neutral'),
      provider.hint ? h('p', { class: 'field-hint' }, t(provider.hint)) : null,
      h(
        'div',
        { class: 'card-actions' },
        buildConnectActions(provider),
        provider.canLogOut
          ? buildButton(t('Disconnect'), () => runProviderAction(() => devaim.logOutOfProvider(provider.id)), { variant: 'quiet' })
          : null,
      ),
    );
  }

  function buildConnectActions(provider: ModelProvider): Child[] {
    if (provider.connectMethod === 'browser-sign-in') {
      return [
        buildButton(provider.connection ? t('Sign in again') : t('Sign in'), () =>
          providerTerminal.run(
            'provider-login',
            provider.hint ? t(provider.hint) : t('Pick {provider} in the list.', { provider: provider.label }),
          ),
        ),
      ];
    }
    if (provider.connectMethod === 'openrouter-sign-in') {
      const button = buildButton(provider.connection ? t('Sign in again') : t('Sign in with OpenRouter'), () => {
        button.disabled = true;
        button.textContent = t('Waiting for your browser…');
        runProviderAction(() => devaim.signInToOpenRouter());
      });
      return [button];
    }
    if (provider.connectMethod === 'api-key') {
      return [
        provider.keyPageUrl ? buildButton(t('Get a key'), () => devaim.openExternal(provider.keyPageUrl ?? '')) : null,
        buildButton(t('Paste key from clipboard'), () => runProviderAction(() => devaim.saveProviderKeyFromClipboard(provider.id))),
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
