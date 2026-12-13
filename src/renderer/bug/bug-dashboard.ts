import type { ConnectorSummary } from '../../shared/contract/agents.ts';
import type { Project } from '../../shared/contract/projects.ts';
import { type InvestigationStatus, parseInvestigationStatus, watchAgentStatus } from '../shared/agent-status.ts';
import { devaim } from '../shared/api.ts';
import { type Tone, buildButton, buildCard, buildErrorText, buildMutedText, buildPill, h, setChildren } from '../shared/dom.ts';
import { capitalize, formatError, formatRelativeTime } from '../shared/format.ts';
import { t } from '../shared/i18n.ts';
import type { Panel } from '../shared/panel.ts';

const CONFIDENCE_LEVELS: Array<{ min: number; label: string; tone: Tone }> = [
  { min: 75, label: t('High'), tone: 'success' },
  { min: 40, label: t('Medium'), tone: 'warning' },
  { min: 0, label: t('Low'), tone: 'danger' },
];
const RISK_TONES: Record<string, Tone> = { low: 'success', medium: 'warning', high: 'danger' };

export function createBugDashboard(initialProject: Project, { onAgentSettingsChange }: { onAgentSettingsChange(): void }): Panel {
  let project = initialProject;
  let status: InvestigationStatus | null = null;
  let connectors: ConnectorSummary[] | null = null;
  let fixError: string | null = null;
  const updatingNote = h(
    'p',
    { class: 'muted dashboard-note', role: 'status', hidden: true },
    t('The agent is writing the status file. The dashboard shows the last valid version.'),
  );
  const statusRow = h('div', { class: 'dashboard-row' });
  const fixesArea = h('div');
  const connectorsArea = h('div');
  const element = h('div', { class: 'dashboard panel-scroll' }, updatingNote, statusRow, fixesArea, connectorsArea);
  watchAgentStatus(project.id, 'investigation-status.json', parseInvestigationStatus, (update) => {
    status = update.status;
    updatingNote.hidden = !update.isUpdating;
    renderStatus();
  });
  renderStatus();
  loadConnectors();
  return { element };

  function renderStatus(): void {
    setChildren(
      statusRow,
      buildConfidenceCard(status),
      buildCard({ title: t('Root cause') }, status?.rootCause ? h('p', {}, status.rootCause) : buildMutedText(t('No hypothesis yet.'))),
    );
    renderFixes();
  }

  function renderFixes(): void {
    const fixes = status?.fixes ?? [];
    setChildren(
      fixesArea,
      buildCard(
        { title: t('Possible fixes'), count: fixes.length > 0 ? fixes.length : null },
        fixError ? h('p', { class: 'form-error', role: 'alert' }, fixError) : null,
        fixes.length === 0
          ? buildMutedText(t('The agent has not proposed a fix yet.'))
          : h('div', { class: 'fix-list' }, fixes.map(buildFixCard)),
      ),
    );
  }

  function buildFixCard(fix: InvestigationStatus['fixes'][number]): HTMLElement {
    const isChosen = fix.id === project.chosenFixId;
    return h(
      'article',
      { class: `fix${isChosen ? ' is-chosen' : ''}` },
      h(
        'div',
        { class: 'fix-header' },
        h('h4', { class: 'fix-title' }, fix.title),
        fix.effort ? buildPill(t('Effort {effort}', { effort: fix.effort })) : null,
        fix.risk ? buildPill(t(`${capitalize(fix.risk)} risk`), RISK_TONES[fix.risk] ?? 'neutral') : null,
        isChosen ? buildPill(t('Chosen'), 'accent') : null,
      ),
      fix.summary ? h('p', {}, fix.summary) : null,
      h(
        'div',
        { class: 'fix-actions' },
        buildButton(isChosen ? t('Send to the agent again') : t('Implement this fix'), () => implementFix(fix), {
          variant: isChosen ? 'quiet' : 'primary',
          size: 'regular',
        }),
      ),
    );
  }

  async function implementFix(fix: InvestigationStatus['fixes'][number]): Promise<void> {
    fixError = null;
    try {
      await devaim.sendToAgent(project.id, buildFixMessage(fix));
      project = await devaim.updateProject(project.id, { chosenFixId: fix.id });
    } catch (error) {
      fixError = formatError(error);
    }
    renderFixes();
  }

  async function loadConnectors(): Promise<void> {
    renderConnectors();
    try {
      connectors = await devaim.listConnectors(project.id);
      renderConnectors();
    } catch (error) {
      setChildren(connectorsArea, buildCard({ title: t('Connectors') }, buildErrorText(error)));
    }
  }

  function renderConnectors(): void {
    setChildren(
      connectorsArea,
      buildCard(
        { title: t('Connectors') },
        buildMutedText(t('Turn off what the agent must not use. Changes apply when the agent restarts.')),
        connectors === null
          ? buildMutedText(t('Looking for connectors…'))
          : connectors.length === 0
            ? buildMutedText(t('No MCP server or command-line tool found.'))
            : h('ul', { class: 'connector-list' }, connectors.map(buildConnectorItem)),
      ),
    );
  }

  function buildConnectorItem(connector: ConnectorSummary): HTMLElement {
    const switchId = `connector-${project.id}-${connector.id}`;
    return h(
      'li',
      { class: 'connector' },
      h('span', { class: `pill kind-${connector.kind}` }, connector.kind === 'mcp' ? 'MCP' : 'CLI'),
      h(
        'label',
        { class: 'connector-text', for: switchId },
        h('span', { class: 'connector-name' }, connector.name),
        h('span', { class: 'muted' }, `${t(connector.description)} · ${t(connector.origin)}`),
      ),
      h('input', {
        id: switchId,
        class: 'switch',
        type: 'checkbox',
        role: 'switch',
        checked: connector.enabled,
        onChange: (event: Event) => toggleConnector(connector.id, (event.target as HTMLInputElement).checked),
      }),
    );
  }

  async function toggleConnector(connectorId: string, isEnabled: boolean): Promise<void> {
    const disabledIds = new Set(project.disabledConnectors);
    if (isEnabled) disabledIds.delete(connectorId);
    else disabledIds.add(connectorId);
    project = await devaim.updateProject(project.id, { disabledConnectors: [...disabledIds] });
    connectors = (connectors ?? []).map((connector) => (connector.id === connectorId ? { ...connector, enabled: isEnabled } : connector));
    onAgentSettingsChange();
  }
}

function buildConfidenceCard(status: InvestigationStatus | null): HTMLElement {
  if (status?.confidence === null || status?.confidence === undefined) {
    return buildCard({ title: t('Confidence') }, buildMutedText(t('The agent has not rated its confidence yet.')));
  }
  const confidence = status.confidence;
  const level = CONFIDENCE_LEVELS.find((candidate) => confidence >= candidate.min) ?? CONFIDENCE_LEVELS[2];
  return buildCard(
    { title: t('Confidence') },
    h(
      'div',
      { class: 'confidence-value' },
      h('span', { class: 'confidence-number' }, `${confidence}%`),
      buildPill(level?.label, level?.tone),
    ),
    h(
      'div',
      {
        class: 'meter',
        role: 'meter',
        'aria-label': t('Confidence in the root cause'),
        'aria-valuemin': '0',
        'aria-valuemax': '100',
        'aria-valuenow': String(confidence),
      },
      h('div', { class: `meter-fill tone-${level?.tone}`, style: `width: ${confidence}%` }),
    ),
    status.confidenceReason ? h('p', {}, status.confidenceReason) : null,
    status.updatedAt ? buildMutedText(t('Updated {time}', { time: formatRelativeTime(status.updatedAt) })) : null,
  );
}

function buildFixMessage(fix: InvestigationStatus['fixes'][number]): string {
  return `Implement the fix "${fix.title}" (id ${fix.id}) from .devaim/investigation-status.json. First say in a few lines what you will change. Then make the change, with a test that fails without the fix.`;
}
