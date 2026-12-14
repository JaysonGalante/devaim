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
    placeholder: t('settings.history.search'),
    'aria-label': t('settings.history.search'),
    onInput: renderSessions,
  });
  const list = h('div', { class: 'history-list' }, buildMutedText(t('settings.history.loading')));
  const element = h(
    'div',
    { class: 'settings-section' },
    h(
      'div',
      { class: 'card-header' },
      h('h2', { class: 'settings-section-title' }, t('settings.history.title')),
      buildButton(t('common.refresh'), loadSessions, { variant: 'quiet' }),
    ),
    h('p', { class: 'muted' }, t('settings.history.description')),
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
        ? buildMutedText(t('settings.history.empty'))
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
                  session.projectTitle ? t('settings.history.project', { title: session.projectTitle }) : session.directory,
                ),
              ),
              h('span', { class: 'muted' }, formatRelativeTime(session.updatedAt)),
              buildButton(
                t('common.delete'),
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
  return session.title || t('settings.history.untitledSession');
}
