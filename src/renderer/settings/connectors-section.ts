import { devaim } from '#renderer/shared/api.ts';
import { buildButton, buildCard, buildMutedText, buildPill, h, renderLoaded } from '#renderer/shared/dom.ts';
import { formatError, translateText } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import { createInlineTerminal } from '#renderer/shared/inline-terminal.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { McpServerDraftProblem, RecommendedConnectorSummary } from '#shared/contract';

export function createConnectorsSection(): Panel {
  const recommended = h('div');
  const list = h('div', { class: 'connector-table' });
  const terminal = createInlineTerminal({ onExit: loadServers });
  const element = h(
    'div',
    { class: 'settings-section' },
    h('div', { class: 'card-header' }, h('h2', { class: 'settings-section-title' }, t('common.connectors'))),
    h('p', { class: 'muted' }, t('settings.connectors.description')),
    recommended,
    buildAddServerCard(),
    list,
    terminal.element,
  );
  return { element, onShow: loadServers };

  function buildAddServerCard(): HTMLElement {
    const nameInput = h('input', { id: 'mcp-server-name', class: 'input mono', type: 'text', autocomplete: 'off', spellcheck: 'false' });
    const targetInput = h('input', {
      id: 'mcp-server-target',
      class: 'input mono',
      type: 'text',
      autocomplete: 'off',
      spellcheck: 'false',
      'aria-describedby': 'mcp-server-target-hint',
    });
    const fields = { name: nameInput, target: targetInput };
    const errorText = h('p', { id: 'mcp-server-error', class: 'form-error', role: 'alert', hidden: true });
    const statusText = h('p', { class: 'field-hint', role: 'status' });
    const addServer = async (event: Event) => {
      event.preventDefault();
      showProblem(null);
      statusText.textContent = '';
      const draft = { name: nameInput.value, target: targetInput.value };
      try {
        const problem = await devaim.addMcpServer(draft);
        if (problem) {
          showProblem(problem);
          return;
        }
        nameInput.value = '';
        targetInput.value = '';
        statusText.textContent = t('settings.connectors.serverAdded', { name: draft.name.trim() });
        loadServers();
      } catch (error) {
        errorText.textContent = formatError(error);
        errorText.hidden = false;
      }
    };
    return buildCard(
      { title: t('settings.connectors.addServerTitle') },
      h(
        'form',
        { class: 'settings-form', onSubmit: addServer },
        h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'mcp-server-name' }, t('common.name')), nameInput),
        h(
          'div',
          { class: 'field' },
          h('label', { class: 'field-label', for: 'mcp-server-target' }, t('settings.connectors.target')),
          targetInput,
          h('p', { id: 'mcp-server-target-hint', class: 'field-hint' }, t('settings.connectors.targetHint')),
        ),
        errorText,
        statusText,
        h(
          'div',
          { class: 'form-actions' },
          buildButton(t('settings.connectors.addServer'), () => {}, { type: 'submit' }),
        ),
      ),
    );

    function showProblem(problem: McpServerDraftProblem | null): void {
      for (const [field, input] of Object.entries(fields)) {
        const isFaulty = problem?.field === field;
        input.setAttribute('aria-invalid', String(isFaulty));
        const hintIds = field === 'target' ? ['mcp-server-target-hint'] : [];
        input.setAttribute('aria-describedby', [...hintIds, ...(isFaulty ? [errorText.id] : [])].join(' '));
      }
      errorText.textContent = problem ? translateText(problem.message) : '';
      errorText.hidden = !problem;
      if (problem) fields[problem.field].focus();
    }
  }

  function loadRecommended(load: () => Promise<RecommendedConnectorSummary[]> = () => devaim.listRecommendedConnectors()): void {
    renderLoaded(recommended, load, (connectors) =>
      buildCard(
        { title: t('settings.connectors.recommendedTitle') },
        h('p', { class: 'field-hint' }, t('settings.connectors.browserHint')),
        h(
          'ul',
          { class: 'connector-list' },
          connectors.map((connector) =>
            h(
              'li',
              { class: 'connector' },
              h(
                'span',
                { class: 'connector-text' },
                h('span', { class: 'connector-name' }, t(connector.name)),
                h('span', { class: 'muted' }, t(connector.description)),
              ),
              connector.isAdded
                ? buildPill(t('settings.connectors.added'), 'success')
                : buildButton(t('settings.connectors.add'), () => {
                    loadRecommended(() => devaim.addRecommendedConnector(connector.id));
                    loadServers();
                  }),
            ),
          ),
        ),
      ),
    );
  }

  function loadServers(): void {
    loadRecommended();
    renderLoaded(
      list,
      () => devaim.listMcpServers(),
      (servers) =>
        servers.length === 0
          ? buildMutedText(t('settings.connectors.empty'))
          : servers.map((server) =>
              h(
                'article',
                { class: 'card connector-card' },
                h(
                  'div',
                  { class: 'card-header' },
                  h('h3', { class: 'card-title' }, server.name),
                  h(
                    'span',
                    { class: 'pill kind-mcp' },
                    server.type === 'remote' ? t('settings.connectors.remote') : t('settings.connectors.local'),
                  ),
                  buildPill(server.origin),
                  buildPill(
                    server.isEnabled ? t('settings.connectors.on') : t('settings.connectors.off'),
                    server.isEnabled ? 'success' : 'neutral',
                  ),
                  server.canAuthenticate
                    ? buildButton(t('settings.connectors.logIn'), () =>
                        terminal.run(`mcp-auth:${server.name}`, t('settings.connectors.logInTo', { name: server.name })),
                      )
                    : null,
                ),
                h('p', { class: 'mono muted connector-target' }, server.target),
                server.origin === 'Claude Code' ? h('p', { class: 'field-hint' }, t('settings.connectors.claudeCodeServer')) : null,
              ),
            ),
      t('settings.connectors.loading'),
    );
  }
}
