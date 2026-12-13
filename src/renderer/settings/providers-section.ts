import type { ModelProvider } from '../../shared/contract/agents.ts';
import { devaim } from '../shared/api.ts';
import { buildButton, buildPill, h, renderLoaded } from '../shared/dom.ts';
import { t } from '../shared/i18n.ts';
import { createInlineTerminal } from '../shared/inline-terminal.ts';
import { fetchModels } from '../shared/model-catalog.ts';
import type { Panel } from '../shared/panel.ts';

export function createProvidersSection(): Panel {
  const grid = h('div', { class: 'provider-grid' });
  const terminal = createInlineTerminal({ onExit: refresh });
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
    grid,
    terminal.element,
  );
  return { element, onShow: () => loadProviders() };

  function loadProviders(load: () => Promise<ModelProvider[]> = async () => devaim.listModelProviders()): void {
    renderLoaded(grid, load, (providers) =>
      providers.map((provider) =>
        h(
          'article',
          { class: 'card provider-card' },
          h(
            'div',
            { class: 'card-header' },
            h('h3', { class: 'card-title' }, provider.label),
            provider.company ? h('span', { class: 'muted' }, provider.company) : null,
          ),
          buildPill(provider.connection ? t(provider.connection) : t('Not connected'), provider.connection ? 'success' : 'neutral'),
          h(
            'div',
            { class: 'card-actions' },
            buildButton(provider.connection ? t('Reconnect') : t('Connect'), () =>
              terminal.run(
                'provider-login',
                provider.loginHint ? t(provider.loginHint) : t('Pick {provider} in the list.', { provider: provider.label }),
              ),
            ),
            provider.canLogOut
              ? buildButton(
                  t('Log out'),
                  () => {
                    loadProviders(() => devaim.logOutOfProvider(provider.id));
                    fetchModels({ refresh: true }).catch(() => {});
                  },
                  { variant: 'quiet' },
                )
              : null,
          ),
        ),
      ),
    );
  }

  function refresh(): void {
    loadProviders();
    fetchModels({ refresh: true }).catch(() => {});
  }
}
