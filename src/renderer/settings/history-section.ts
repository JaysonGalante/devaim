import { devaim } from '#renderer/shared/api.ts';
import { buildButton, buildErrorText, buildMutedText, h, setChildren } from '#renderer/shared/dom.ts';
import { filterByQuery, formatRelativeTime } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { SessionSummary } from '#shared/contract';

export function createHistorySection(): Panel {
  let sessions: SessionSummary[] = [];
  const searchInput = h('input', {
    class: 'input',
    type: 'search',
    placeholder: t('Search the sessions'),
    'aria-label': t('Search the sessions'),
    onInput: renderSessions,
  });
  const list = h('div', { class: 'history-list' }, buildMutedText(t('Loading the history…')));
  const element = h(
    'div',
    { class: 'settings-section' },
    h(
      'div',
      { class: 'card-header' },
      h('h2', { class: 'settings-section-title' }, t('History')),
      buildButton(t('Refresh'), loadSessions, { variant: 'quiet' }),
    ),
    h(
      'p',
      { class: 'muted' },
      t('The agent sessions OpenCode kept for this repository, newest first. Deleting a session deletes its conversation.'),
    ),
    searchInput,
    list,
  );
  return { element, onShow: loadSessions };

  async function loadSessions(): Promise<void> {
    try {
      sessions = await devaim.listSessionHistory();
      renderSessions();
    } catch (error) {
      setChildren(list, buildErrorText(error));
    }
  }

  function renderSessions(): void {
    const shownSessions = filterByQuery(
      sessions,
      searchInput.value,
      (session) => `${describeTitle(session)} ${session.projectTitle ?? ''} ${session.directory}`,
    );
    setChildren(
      list,
      shownSessions.length === 0
        ? buildMutedText(t('No session found.'))
        : shownSessions.map((session) =>
            h(
              'div',
              { class: 'history-row' },
              h(
                'div',
                { class: 'history-text' },
                h('span', { class: 'connector-name' }, describeTitle(session)),
                h(
                  'span',
                  { class: 'muted' },
                  session.projectTitle ? t('Project: {title}', { title: session.projectTitle }) : session.directory,
                ),
              ),
              h('span', { class: 'muted' }, formatRelativeTime(session.updatedAt)),
              buildButton(
                t('Delete'),
                async () => {
                  try {
                    if (await devaim.deleteSession(session.id, describeTitle(session))) await loadSessions();
                  } catch (error) {
                    setChildren(list, buildErrorText(error));
                  }
                },
                { variant: 'danger-quiet' },
              ),
            ),
          ),
    );
  }
}

function describeTitle(session: SessionSummary): string {
  return session.title || t('Untitled session');
}
