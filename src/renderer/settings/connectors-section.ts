import {
  addMcpServer,
  addRecommendedConnector,
  deleteMcpServer,
  readMcpServers,
  readRecommendedConnectors,
  updateMcpServer,
} from '#renderer/agents/index.ts';
import {
  buildButton,
  buildCard,
  buildErrorText,
  buildMutedText,
  buildPill,
  h,
  renderLoaded,
  setAttributeText,
  setChildren,
  setText,
} from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import { createInlineTerminal } from '#renderer/shared/inline-terminal.ts';
import { trackLatestCall } from '#renderer/shared/latest-call.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import type { McpServerDraft, McpServerDraftProblem, McpServerSummary, RecommendedConnectorSummary } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';

type FocusAfterLoad = { kind: 'connector'; name: string } | { kind: 'list'; preferredIndex: number };

export function createConnectorsSection(): Panel {
  let servers: McpServerSummary[] = [];
  let editingServerName: string | null = null;
  let isBusy = false;

  const recommended = h('div');
  const listError = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const listStatus = h('p', { class: 'field-hint', role: 'status' });
  const list = h('section', { class: 'connector-table', tabindex: '-1', 'aria-label': text('settings.connectors.listLabel') });
  const terminal = createInlineTerminal({ onExit: () => void loadServers() });
  const element = h(
    'div',
    { class: 'settings-section' },
    h('div', { class: 'card-header' }, h('h2', { class: 'settings-section-title' }, text('common.connectors'))),
    h('p', { class: 'muted' }, text('settings.connectors.description')),
    recommended,
    buildAddServerCard(),
    listError,
    listStatus,
    list,
    terminal.element,
  );
  return {
    element,
    onShow: () => {
      editingServerName = null;
      clearListMessages();
      void loadServers();
    },
  };

  function buildAddServerCard(): HTMLElement {
    const statusText = h('p', { class: 'field-hint', role: 'status' });
    const form = buildServerForm({
      idPrefix: 'mcp-server',
      initial: { name: '', target: '' },
      submitLabel: text('settings.connectors.addServer'),
      submitVariant: 'default',
      statusText,
      onSubmit: async (draft, resetInputs) => {
        const problem = await addMcpServer(windowData(), draft);
        if (problem) return problem;
        resetInputs();
        editingServerName = null;
        clearListMessages();
        setText(statusText, text('settings.connectors.serverAdded', { name: draft.name.trim() }));
        void loadServers();
        return null;
      },
    });
    return buildCard({ title: text('settings.connectors.addServerTitle') }, form);
  }

  function buildEditServerCard(server: McpServerSummary): HTMLElement {
    const cancel = () => {
      editingServerName = null;
      renderServers();
      focusConnectorAction(server.name, 'edit');
    };
    const form = buildServerForm({
      idPrefix: 'edit-mcp-server',
      initial: { name: server.name, target: server.editTarget ?? '' },
      submitLabel: text('common.save'),
      submitVariant: 'primary',
      onCancel: cancel,
      onSubmit: async (draft) => {
        const problem = await updateMcpServer(windowData(), server.name, draft);
        if (problem) return problem;
        const savedName = draft.name.trim();
        editingServerName = null;
        clearListMessages();
        setText(listStatus, text('settings.connectors.serverSaved', { name: savedName }));
        await loadServers({ focus: { kind: 'connector', name: savedName } });
        return null;
      },
    });
    const editTitle = text('settings.connectors.editServerTitle', { name: server.name });
    setAttributeText(form, 'aria-label', editTitle);
    form.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      cancel();
    });
    return h(
      'article',
      { class: 'card connector-card' },
      h('div', { class: 'card-header' }, h('h3', { class: 'card-title' }, editTitle)),
      form,
    );
  }

  function buildServerForm({
    idPrefix,
    initial,
    submitLabel,
    submitVariant,
    statusText,
    onCancel,
    onSubmit,
  }: {
    idPrefix: string;
    initial: McpServerDraft;
    submitLabel: Text;
    submitVariant: 'default' | 'primary';
    statusText?: HTMLElement;
    onCancel?: () => void;
    onSubmit: (draft: McpServerDraft, resetInputs: () => void) => Promise<McpServerDraftProblem | null>;
  }): HTMLFormElement {
    const nameId = `${idPrefix}-name`;
    const targetId = `${idPrefix}-target`;
    const targetHintId = `${idPrefix}-target-hint`;
    const errorId = `${idPrefix}-error`;
    const nameInput = h('input', {
      id: nameId,
      class: 'input mono',
      type: 'text',
      autocomplete: 'off',
      spellcheck: 'false',
      value: initial.name,
    });
    const targetInput = h('input', {
      id: targetId,
      class: 'input mono',
      type: 'text',
      autocomplete: 'off',
      spellcheck: 'false',
      value: initial.target,
      'aria-describedby': targetHintId,
    });
    const fields = { name: nameInput, target: targetInput };
    const errorText = h('p', { id: errorId, class: 'form-error', role: 'alert', hidden: true });
    const submitButton = buildButton(submitLabel, () => {}, { variant: submitVariant, type: 'submit' });
    const resetInputs = () => {
      nameInput.value = '';
      targetInput.value = '';
    };
    const handleSubmit = async (event: Event) => {
      event.preventDefault();
      showProblem(null);
      if (statusText) statusText.textContent = '';
      const draft = { name: nameInput.value, target: targetInput.value };
      const wasFocusedInForm = form.contains(document.activeElement);
      submitButton.disabled = true;
      let failedWithError = false;
      try {
        const problem = await onSubmit(draft, resetInputs);
        if (problem) showProblem(problem);
      } catch (error) {
        failedWithError = true;
        setText(errorText, formatError(error));
        errorText.hidden = false;
      } finally {
        submitButton.disabled = false;
        if (failedWithError && wasFocusedInForm && form.isConnected && !form.contains(document.activeElement)) {
          submitButton.focus();
        }
      }
    };
    const form = h(
      'form',
      { class: 'settings-form', onSubmit: handleSubmit },
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: nameId }, text('common.name')), nameInput),
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field-label', for: targetId }, text('settings.connectors.target')),
        targetInput,
        h('p', { id: targetHintId, class: 'field-hint' }, text('settings.connectors.targetHint')),
      ),
      errorText,
      statusText ?? null,
      h(
        'div',
        { class: 'form-actions' },
        submitButton,
        onCancel ? buildButton(text('common.cancel'), onCancel, { variant: 'quiet' }) : null,
      ),
    );
    return form;

    function showProblem(problem: McpServerDraftProblem | null): void {
      for (const [field, input] of Object.entries(fields)) {
        const isFaulty = problem?.field === field;
        input.setAttribute('aria-invalid', String(isFaulty));
        const hintIds = field === 'target' ? [targetHintId] : [];
        input.setAttribute('aria-describedby', [...hintIds, ...(isFaulty ? [errorText.id] : [])].join(' '));
      }
      setText(errorText, problem?.message ?? '');
      errorText.hidden = !problem;
      if (problem) fields[problem.field].focus();
    }
  }

  function loadRecommended(
    load: () => Promise<RecommendedConnectorSummary[]> = () => readRecommendedConnectors(windowData()),
  ): Promise<void> {
    return renderLoaded(recommended, load, (connectors) =>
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
                    void (async () => {
                      await loadRecommended(() => addRecommendedConnector(windowData(), connector.id));
                      await loadServers({ reloadRecommended: false });
                    })();
                  }),
            ),
          ),
        ),
      ),
    );
  }

  async function loadServers({
    focus,
    reloadRecommended = true,
  }: { focus?: FocusAfterLoad; reloadRecommended?: boolean } = {}): Promise<void> {
    const isLatestLoad = trackLatestCall(list);
    setChildren(list, buildMutedText(text('settings.connectors.loading')));
    list.setAttribute('aria-busy', 'true');
    if (reloadRecommended) void loadRecommended();
    try {
      const loaded = await readMcpServers(windowData());
      if (!isLatestLoad()) return;
      servers = loaded;
      if (editingServerName && !servers.some((server) => server.name === editingServerName && server.isEditable)) {
        editingServerName = null;
      }
      renderServers();
      applyFocus(focus);
    } catch (error) {
      if (isLatestLoad()) setChildren(list, buildErrorText(error));
    } finally {
      if (isLatestLoad()) list.removeAttribute('aria-busy');
    }
  }

  function renderServers(): void {
    setChildren(
      list,
      servers.length === 0
        ? buildMutedText(text('settings.connectors.empty'))
        : servers.map((server) =>
            editingServerName === server.name && server.isEditable ? buildEditServerCard(server) : buildServerCard(server),
          ),
    );
  }

  function buildServerCard(server: McpServerSummary): HTMLElement {
    const actionsDisabled = isBusy || editingServerName !== null;
    const editButton = server.isEditable
      ? buildButton(
          text('common.edit'),
          () => {
            editingServerName = server.name;
            clearListMessages();
            renderServers();
            list.querySelector<HTMLInputElement>('#edit-mcp-server-name')?.focus();
          },
          { ariaLabel: text('settings.connectors.editLabel', { name: server.name }), disabled: actionsDisabled },
        )
      : null;
    if (editButton) editButton.dataset.connectorEdit = server.name;

    const deleteButton = server.isEditable
      ? buildButton(text('common.delete'), () => void handleDelete(server), {
          variant: 'danger-quiet',
          ariaLabel: text('settings.connectors.deleteLabel', { name: server.name }),
          disabled: actionsDisabled,
        })
      : null;
    if (deleteButton) deleteButton.dataset.connectorDelete = server.name;

    const logInButton = server.canAuthenticate
      ? buildButton(
          text('settings.connectors.logIn'),
          () => terminal.run(`mcp-auth:${server.name}`, text('settings.connectors.logInTo', { name: server.name })),
          { disabled: actionsDisabled },
        )
      : null;

    const hasActions = Boolean(logInButton || editButton || deleteButton);

    return h(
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
        hasActions ? h('div', { class: 'toolbar-actions' }, logInButton, editButton, deleteButton) : null,
      ),
      h('p', { class: 'mono muted connector-target' }, server.target),
      buildSourceHint(server),
    );
  }

  function buildSourceHint(server: McpServerSummary): HTMLElement | null {
    if (server.origin === 'Claude Code') return h('p', { class: 'field-hint' }, text('settings.connectors.claudeCodeServer'));
    if (server.isEditable) return null;
    return h(
      'p',
      { class: 'field-hint' },
      server.sourcePath
        ? text('settings.connectors.otherConfigServer', { path: server.sourcePath })
        : text('settings.connectors.otherConfigServerUnknown'),
    );
  }

  async function handleDelete(server: McpServerSummary): Promise<void> {
    if (isBusy) return;
    isBusy = true;
    clearListMessages();
    const deletedIndex = servers.findIndex((candidate) => candidate.name === server.name);
    renderServers();
    try {
      const deleted = await deleteMcpServer(windowData(), server.name);
      isBusy = false;
      if (!deleted) {
        renderServers();
        focusConnectorAction(server.name, 'delete');
        return;
      }
      if (editingServerName === server.name) editingServerName = null;
      setText(listStatus, text('settings.connectors.serverDeleted', { name: server.name }));
      await loadServers({ focus: { kind: 'list', preferredIndex: Math.max(0, deletedIndex) } });
    } catch (error) {
      isBusy = false;
      setText(listError, formatError(error));
      listError.hidden = false;
      renderServers();
      focusConnectorAction(server.name, 'delete');
    }
  }

  function applyFocus(focus?: FocusAfterLoad): void {
    if (!focus) return;
    if (focus.kind === 'connector') {
      focusConnectorAction(focus.name, 'edit');
      return;
    }
    const cards = [...list.querySelectorAll<HTMLElement>('.connector-card')];
    const targetCard = cards[Math.min(focus.preferredIndex, cards.length - 1)];
    const action = targetCard?.querySelector<HTMLElement>('button:not(:disabled)');
    (action ?? list).focus();
  }

  function focusConnectorAction(name: string, action: 'edit' | 'delete'): void {
    const attribute = action === 'edit' ? 'data-connector-edit' : 'data-connector-delete';
    const button = list.querySelector<HTMLElement>(`[${attribute}="${CSS.escape(name)}"]`);
    (button ?? list).focus();
  }

  function clearListMessages(): void {
    listError.hidden = true;
    listError.textContent = '';
    listStatus.textContent = '';
  }
}
