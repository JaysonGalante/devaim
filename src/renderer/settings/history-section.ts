import { deleteSession, readSessionHistory } from '#renderer/agents/index.ts';
import { buildButton, buildErrorText, buildMutedText, h, setChildren } from '#renderer/shared/dom.ts';
import { filterByQuery } from '#renderer/shared/filter-by-query.ts';
import { formatRelativeTime } from '#renderer/shared/format.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import type { SessionSummary } from '#shared/contract';
import { type Text, joinTexts, rawText, text } from '#shared/i18n/text.ts';

export function createHistorySection(): Panel {
  let sessions: SessionSummary[] = [];
  const searchInput = h('input', {
    class: 'input',
    type: 'search',
    placeholder: text('settings.history.search'),
    'aria-label': text('settings.history.search'),
    onInput: renderSessions,
  });
  const list = h('div', { class: 'history-list' }, buildMutedText(text('settings.history.loading')));
  const element = h(
    'div',
    { class: 'settings-section' },
    h(
      'div',
      { class: 'card-header' },
      h('h2', { class: 'settings-section-title' }, text('settings.history.title')),
      buildButton(text('common.refresh'), loadSessions, { variant: 'quiet' }),
    ),
    h('p', { class: 'muted' }, text('settings.history.description')),
    searchInput,
    list,
  );
  return { element, onShow: loadSessions };

  async function loadSessions(): Promise<void> {
    try {
      sessions = await readSessionHistory(windowData());
      renderSessions();
    } catch (error) {
      setChildren(list, buildErrorText(error));
    }
  }

  function renderSessions(): void {
    const shownSessions = filterByQuery(sessions, searchInput.value, (session) =>
      joinTexts([describeTitle(session), session.projectTitle ?? '', session.directory], ' '),
    );
    setChildren(
      list,
      shownSessions.length === 0
        ? buildMutedText(text('settings.history.empty'))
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
                  session.projectTitle ? text('settings.history.project', { title: session.projectTitle }) : session.directory,
                ),
              ),
              h('span', { class: 'muted' }, formatRelativeTime(session.updatedAt)),
              buildButton(
                text('common.delete'),
                async () => {
                  try {
                    if (await deleteSession(windowData(), session.id, describeTitle(session))) await loadSessions();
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

function describeTitle(session: SessionSummary): Text {
  return session.title ? rawText(session.title) : text('settings.history.untitledSession');
}
