import { devaim } from '#renderer/shared/api.ts';
import { buildButton, buildCard, buildMutedText, buildPill, h, renderLoaded } from '#renderer/shared/dom.ts';
import { t } from '#renderer/shared/i18n.ts';
import { createInlineTerminal } from '#renderer/shared/inline-terminal.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { RecommendedConnectorSummary } from '#shared/contract';

export function createConnectorsSection(): Panel {
  const recommended = h('div');
  const list = h('div', { class: 'connector-table' });
  const terminal = createInlineTerminal({ onExit: loadServers });
  const element = h(
    'div',
    { class: 'settings-section' },
    h(
      'div',
      { class: 'card-header' },
      h('h2', { class: 'settings-section-title' }, t('Connectors')),
      buildButton(t('Add an MCP server'), () =>
        terminal.run('mcp-add', t('Answer the questions to add an MCP server to your OpenCode config.')),
      ),
    ),
    h(
      'p',
      { class: 'muted' },
      t(
        'MCP servers give the agents other tools, such as Google Drive, Datadog or Trello. Bug projects can turn each one off in their dashboard.',
      ),
    ),
    recommended,
    list,
    terminal.element,
  );
  return { element, onShow: loadServers };

  function loadRecommended(load: () => Promise<RecommendedConnectorSummary[]> = () => devaim.listRecommendedConnectors()): void {
    renderLoaded(recommended, load, (connectors) =>
      buildCard(
        { title: t('Recommended: browser control') },
        h(
          'p',
          { class: 'field-hint' },
          t('Let the agents drive a browser, for example to test a change in the app. Claude in Chrome only works in the Claude apps.'),
        ),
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
                ? buildPill(t('Added'), 'success')
                : buildButton(t('Add'), () => {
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
          ? buildMutedText(t('No MCP server yet.'))
          : servers.map((server) =>
              h(
                'article',
                { class: 'card connector-card' },
                h(
                  'div',
                  { class: 'card-header' },
                  h('h3', { class: 'card-title' }, server.name),
                  h('span', { class: 'pill kind-mcp' }, server.type === 'remote' ? t('Remote') : t('Local')),
                  buildPill(t(server.origin)),
                  buildPill(server.isEnabled ? t('On') : t('Off'), server.isEnabled ? 'success' : 'neutral'),
                  server.canAuthenticate
                    ? buildButton(t('Log in'), () => terminal.run(`mcp-auth:${server.name}`, t('Log in to {name}.', { name: server.name })))
                    : null,
                ),
                h('p', { class: 'mono muted connector-target' }, server.target),
                server.origin === 'Claude Code'
                  ? h('p', { class: 'field-hint' }, t('From your Claude Code config. Change it in Claude Code.'))
                  : null,
              ),
            ),
      t('Loading the MCP servers…'),
    );
  }
}
