import { type DriStatus, type SpecStatus, describeSpecTitle, parseDriStatus, watchAgentStatus } from '#renderer/shared/agent-status.ts';
import { type Child, type Tone, buildCard, buildMutedText, h, setChildrenKeepingFocus } from '#renderer/shared/dom.ts';
import { formatRelativeTime } from '#renderer/shared/format.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { Project } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { createConfluencePages } from './confluence-pages.ts';

const SPEC_MARKERS: Record<SpecStatus, { symbol: string; label: Text; tone: Tone }> = {
  filled: { symbol: '✓', label: text('dri.dashboard.filled'), tone: 'success' },
  partial: { symbol: '◐', label: text('dri.dashboard.partial'), tone: 'warning' },
  missing: { symbol: '○', label: text('dri.dashboard.missing'), tone: 'danger' },
};

export function createDriDashboard(project: Project): Panel {
  const updatingNote = h('p', { class: 'muted dashboard-note', role: 'status', hidden: true }, text('dri.dashboard.statusBeingWritten'));
  const statusArea = h('div', { class: 'dashboard-stack' });
  const element = h('div', { class: 'dashboard panel-scroll' }, updatingNote, statusArea, createConfluencePages(project).element);
  const titleIdPrefix = `dri-${project.id}`;
  watchAgentStatus(project.id, 'dri-status.json', parseDriStatus, ({ status, isUpdating }) => {
    updatingNote.hidden = !isUpdating;
    const scrollTops = readScrollTops(statusArea);
    setChildrenKeepingFocus(
      statusArea,
      buildSummaryCard(status),
      h(
        'div',
        { class: 'dashboard-row' },
        buildSpecsCard(status, `${titleIdPrefix}-specs-title`),
        buildQuestionsCard(status, `${titleIdPrefix}-questions-title`),
      ),
    );
    restoreScrollTops(statusArea, scrollTops);
  });
  return { element };
}

function readScrollTops(statusArea: HTMLElement): Map<string | undefined, number> {
  return new Map([...statusArea.querySelectorAll<HTMLElement>('.card-scroll')].map((box) => [box.dataset.focusKey, box.scrollTop]));
}

function restoreScrollTops(statusArea: HTMLElement, scrollTops: Map<string | undefined, number>): void {
  for (const box of statusArea.querySelectorAll<HTMLElement>('.card-scroll')) box.scrollTop = scrollTops.get(box.dataset.focusKey) ?? 0;
}

function buildSummaryCard(status: DriStatus | null): HTMLElement {
  return buildCard(
    { title: text('dri.dashboard.featureSummary') },
    status?.summary ? h('p', {}, status.summary) : buildMutedText(text('dri.dashboard.noSummaryYet')),
    status?.updatedAt ? buildMutedText(text('dri.dashboard.updated', { time: formatRelativeTime(status.updatedAt) })) : null,
  );
}

function buildSpecsCard(status: DriStatus | null, titleId: string): HTMLElement {
  const specs = status?.specs ?? [];
  const filledCount = specs.filter((spec) => spec.status === 'filled').length;
  return buildCard(
    {
      title: text('dri.dashboard.specs'),
      titleId,
      count: specs.length > 0 ? text('dri.dashboard.filledCount', { filled: filledCount, total: specs.length }) : null,
    },
    buildScrollBox(
      titleId,
      specs.length === 0
        ? buildMutedText(text('dri.dashboard.noSpecYet'))
        : buildCheckList(specs.map((spec) => ({ marker: SPEC_MARKERS[spec.status], title: describeSpecTitle(spec), detail: spec.source }))),
    ),
  );
}

function buildQuestionsCard(status: DriStatus | null, titleId: string): HTMLElement {
  const questions = status?.questions ?? [];
  const openQuestions = questions.filter((question) => question.status === 'open');
  const answeredQuestions = questions.filter((question) => question.status === 'answered');
  return buildCard(
    { title: text('dri.dashboard.openQuestions'), titleId, count: openQuestions.length },
    buildScrollBox(
      titleId,
      openQuestions.length === 0
        ? buildMutedText(questions.length === 0 ? text('dri.dashboard.noQuestionYet') : text('dri.dashboard.allAnswered'))
        : buildCheckList(
            openQuestions.map((question) => ({
              marker: { symbol: '?', label: '', tone: 'warning' },
              title: question.question,
              detail: question.owner ? text('dri.dashboard.askOwner', { owner: question.owner }) : '',
            })),
          ),
      answeredQuestions.length > 0
        ? h(
            'details',
            { class: 'answered-questions' },
            h('summary', {}, text('dri.dashboard.answered', { count: answeredQuestions.length })),
            buildCheckList(
              answeredQuestions.map((question) => ({
                marker: { symbol: '✓', label: '', tone: 'success' },
                title: question.question,
                detail: question.answer,
              })),
            ),
          )
        : null,
    ),
  );
}

function buildScrollBox(titleId: string, ...children: Child[]): HTMLElement {
  return h('div', { class: 'card-scroll', tabindex: '0', role: 'region', 'aria-labelledby': titleId, 'data-focus-key': titleId }, children);
}

function buildCheckList(
  items: Array<{ marker: { symbol: string; label: Text | string; tone: Tone }; title: Text | string; detail: Text | string }>,
): HTMLElement {
  return h(
    'ul',
    { class: 'check-list' },
    items.map(({ marker, title, detail }) =>
      h(
        'li',
        { class: 'check-item' },
        h(
          'span',
          {
            class: `check-marker tone-${marker.tone}`,
            'aria-label': marker.label || null,
            'aria-hidden': marker.label ? null : 'true',
            title: marker.label || null,
          },
          marker.symbol,
        ),
        h('span', { class: 'check-text' }, h('span', {}, title), detail ? h('span', { class: 'muted' }, detail) : null),
      ),
    ),
  );
}
