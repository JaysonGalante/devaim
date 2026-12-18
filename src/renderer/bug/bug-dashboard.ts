import {
  type InvestigationFix,
  type InvestigationStatus,
  describeFixTitle,
  parseInvestigationStatus,
  watchAgentStatus,
} from '#renderer/shared/agent-status.ts';
import { readProjectConnectors } from '#renderer/agents/index.ts';
import { updateProject } from '#renderer/projects/index.ts';
import { devaim } from '#renderer/shared/api.ts';
import {
  type Tone,
  buildButton,
  buildCard,
  buildErrorText,
  buildMutedText,
  buildPill,
  h,
  setChildren,
  setChildrenKeepingFocus,
} from '#renderer/shared/dom.ts';
import { formatError, formatRelativeTime } from '#renderer/shared/format.ts';
import { trackLatestCall } from '#renderer/shared/latest-call.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import type { ConnectorSummary, Project } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { openFixDetailsDialog } from './fix-details-dialog.ts';
import { buildFixPills, buildImplementButton } from './fix-elements.ts';
import { buildFixMessage } from './fix-message.ts';

const CONFIDENCE_LEVELS: Array<{ min: number; label: Text; tone: Tone }> = [
  { min: 75, label: text('bug.dashboard.confidenceHigh'), tone: 'success' },
  { min: 40, label: text('bug.dashboard.confidenceMedium'), tone: 'warning' },
  { min: 0, label: text('bug.dashboard.confidenceLow'), tone: 'danger' },
];

export interface BugDashboardPanel extends Panel {
  update(project: Project): void;
}

export function createBugDashboard(
  initialProject: Project,
  { onAgentSettingsChange }: { onAgentSettingsChange(): void },
): BugDashboardPanel {
  const data = windowData();
  let project = initialProject;
  let status: InvestigationStatus | null = null;
  let connectors: ConnectorSummary[] | null = null;
  let fixError: Text | null = null;
  const updatingNote = h('p', { class: 'muted dashboard-note', role: 'status', hidden: true }, text('bug.dashboard.statusBeingWritten'));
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
  return {
    element,
    onShow: loadConnectors,
    update(nextProject) {
      const connectorsChanged =
        nextProject.disabledConnectors.length !== project.disabledConnectors.length ||
        nextProject.disabledConnectors.some((id, index) => id !== project.disabledConnectors[index]);
      project = nextProject;
      if (connectorsChanged) loadConnectors();
    },
  };

  function renderStatus(): void {
    setChildren(
      statusRow,
      buildConfidenceCard(status),
      buildCard(
        { title: text('bug.dashboard.rootCause') },
        status?.rootCause ? h('p', {}, status.rootCause) : buildMutedText(text('bug.dashboard.noHypothesisYet')),
      ),
    );
    renderFixes();
  }

  function renderFixes(): void {
    const fixes = status?.fixes ?? [];
    setChildrenKeepingFocus(
      fixesArea,
      buildCard(
        { title: text('bug.dashboard.possibleFixes'), count: fixes.length > 0 ? fixes.length : null },
        fixError ? h('p', { class: 'form-error', role: 'alert' }, fixError) : null,
        fixes.length === 0 ? buildMutedText(text('bug.dashboard.noFixYet')) : h('div', { class: 'fix-list' }, fixes.map(buildFixCard)),
      ),
    );
  }

  function buildFixCard(fix: InvestigationFix): HTMLElement {
    const isChosen = fix.id === project.chosenFixId;
    return h(
      'article',
      { class: `fix${isChosen ? ' is-chosen' : ''}` },
      h(
        'div',
        { class: 'fix-header' },
        h('h4', { class: 'fix-title' }, describeFixTitle(fix)),
        buildFixPills(fix),
        isChosen ? buildPill(text('bug.dashboard.chosen'), 'accent') : null,
      ),
      fix.summary ? h('p', {}, fix.summary) : null,
      h(
        'div',
        { class: 'fix-actions' },
        buildButton(text('bug.dashboard.details'), () => showFixDetails(fix), {
          variant: 'quiet',
          size: 'regular',
          ariaLabel: text('bug.dashboard.detailsLabel', { title: describeFixTitle(fix) }),
          focusKey: `${fix.id}:details`,
        }),
        buildImplementButton({ isChosen, onClick: () => implementFix(fix), focusKey: `${fix.id}:implement` }),
      ),
    );
  }

  async function showFixDetails(fix: InvestigationFix): Promise<void> {
    const choice = await openFixDetailsDialog(fix, { isChosen: fix.id === project.chosenFixId });
    if (choice !== 'implement') return;
    const currentFix = status?.fixes.find((candidate) => candidate.id === fix.id);
    if (currentFix) {
      await implementFix(currentFix);
      return;
    }
    fixError = text('bug.dashboard.fixRemoved');
    renderFixes();
  }

  async function implementFix(fix: InvestigationFix): Promise<void> {
    fixError = null;
    try {
      await devaim.sendToAgent(project.id, buildFixMessage(fix));
      project = await updateProject(data, project.id, { chosenFixId: fix.id });
    } catch (error) {
      fixError = formatError(error);
    }
    renderFixes();
  }

  async function loadConnectors(): Promise<void> {
    const isLatestLoad = trackLatestCall(connectorsArea);
    renderConnectors();
    try {
      const loaded = await readProjectConnectors(data, project.id);
      if (!isLatestLoad()) return;
      connectors = loaded;
      renderConnectors();
    } catch (error) {
      if (isLatestLoad()) setChildren(connectorsArea, buildCard({ title: text('common.connectors') }, buildErrorText(error)));
    }
  }

  function renderConnectors(): void {
    setChildren(
      connectorsArea,
      buildCard(
        { title: text('common.connectors') },
        buildMutedText(text('bug.dashboard.connectorsHint')),
        connectors === null
          ? buildMutedText(text('bug.dashboard.loadingConnectors'))
          : connectors.length === 0
            ? buildMutedText(text('bug.dashboard.noConnector'))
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
        h('span', { class: 'muted' }, text(connector.description), ' · ', text(connector.origin)),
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
    project = await updateProject(data, project.id, { disabledConnectors: [...disabledIds] });
    connectors = (connectors ?? []).map((connector) => (connector.id === connectorId ? { ...connector, enabled: isEnabled } : connector));
    onAgentSettingsChange();
  }
}

function buildConfidenceCard(status: InvestigationStatus | null): HTMLElement {
  if (status?.confidence === null || status?.confidence === undefined) {
    return buildCard({ title: text('bug.dashboard.confidence') }, buildMutedText(text('bug.dashboard.noConfidenceYet')));
  }
  const confidence = status.confidence;
  const level = CONFIDENCE_LEVELS.find((candidate) => confidence >= candidate.min) ?? CONFIDENCE_LEVELS[2];
  return buildCard(
    { title: text('bug.dashboard.confidence') },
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
        'aria-label': text('bug.dashboard.confidenceLabel'),
        'aria-valuemin': '0',
        'aria-valuemax': '100',
        'aria-valuenow': String(confidence),
      },
      h('div', { class: `meter-fill tone-${level?.tone}`, style: `width: ${confidence}%` }),
    ),
    status.confidenceReason ? h('p', {}, status.confidenceReason) : null,
    status.updatedAt ? buildMutedText(text('bug.dashboard.updated', { time: formatRelativeTime(status.updatedAt) })) : null,
  );
}
