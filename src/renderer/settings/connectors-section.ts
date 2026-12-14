import { devaim } from '#renderer/shared/api.ts';
import { buildButton, buildCard, buildMutedText, buildPill, h, renderLoaded, setText } from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import { createInlineTerminal } from '#renderer/shared/inline-terminal.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { McpServerDraftProblem, RecommendedConnectorSummary } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';

export function createConnectorsSection(): Panel {
  const recommended = h('div');
  const list = h('div', { class: 'connector-table' });
  const terminal = createInlineTerminal({ onExit: loadServers });
  const element = h(
    'div',
    { class: 'settings-section' },
    h('div', { class: 'card-header' }, h('h2', { class: 'settings-section-title' }, text('common.connectors'))),
    h('p', { class: 'muted' }, text('settings.connectors.description')),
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
        setText(statusText, text('settings.connectors.serverAdded', { name: draft.name.trim() }));
        loadServers();
      } catch (error) {
        setText(errorText, formatError(error));
        errorText.hidden = false;
      }
    };
    return buildCard(
      { title: text('settings.connectors.addServerTitle') },
      h(
        'form',
        { class: 'settings-form', onSubmit: addServer },
        h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'mcp-server-name' }, text('common.name')), nameInput),
        h(
          'div',
          { class: 'field' },
          h('label', { class: 'field-label', for: 'mcp-server-target' }, text('settings.connectors.target')),
          targetInput,
          h('p', { id: 'mcp-server-target-hint', class: 'field-hint' }, text('settings.connectors.targetHint')),
        ),
        errorText,
        statusText,
        h(
          'div',
          { class: 'form-actions' },
          buildButton(text('settings.connectors.addServer'), () => {}, { type: 'submit' }),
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
      setText(errorText, problem?.message ?? '');
      errorText.hidden = !problem;
      if (problem) fields[problem.field].focus();
    }
  }

  function loadRecommended(load: () => Promise<RecommendedConnectorSummary[]> = () => devaim.listRecommendedConnectors()): void {
    renderLoaded(recommended, load, (connectors) =>
      buildCard(
        { title: text('settings.connectors.recommendedTitle') },
        h('p', { class: 'field-hint' }, text('settings.connectors.browserHint')),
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
                h('span', { class: 'connector-name' }, text(connector.name)),
                h('span', { class: 'muted' }, text(connector.description)),
              ),
              connector.isAdded
                ? buildPill(text('settings.connectors.added'), 'success')
                : buildButton(text('settings.connectors.add'), () => {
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
    renderLoaded(
      list,
      () => devaim.listMcpServers(),
      (servers) =>
        servers.length === 0
          ? buildMutedText(text('settings.connectors.empty'))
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
                    server.type === 'remote' ? text('settings.connectors.remote') : text('settings.connectors.local'),
                  ),
                  buildPill(server.origin),
                  buildPill(
                    server.isEnabled ? text('settings.connectors.on') : text('settings.connectors.off'),
                    server.isEnabled ? 'success' : 'neutral',
                  ),
                  server.canAuthenticate
                    ? buildButton(text('settings.connectors.logIn'), () =>
                        terminal.run(`mcp-auth:${server.name}`, text('settings.connectors.logInTo', { name: server.name })),
                      )
                    : null,
                ),
                h('p', { class: 'mono muted connector-target' }, server.target),
                server.origin === 'Claude Code' ? h('p', { class: 'field-hint' }, text('settings.connectors.claudeCodeServer')) : null,
              ),
            ),
      text('settings.connectors.loading'),
    );
    loadRecommended();
  }
}
