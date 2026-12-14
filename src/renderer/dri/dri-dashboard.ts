import { type DriStatus, type SpecStatus, parseDriStatus, watchAgentStatus } from '#renderer/shared/agent-status.ts';
import { type Tone, buildCard, buildMutedText, h, setChildren } from '#renderer/shared/dom.ts';
import { formatRelativeTime } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { Project } from '#shared/contract';
import { createConfluencePages } from './confluence-pages.ts';

const SPEC_MARKERS: Record<SpecStatus, { symbol: string; label: string; tone: Tone }> = {
  filled: { symbol: '✓', label: t('dri.dashboard.filled'), tone: 'success' },
  partial: { symbol: '◐', label: t('dri.dashboard.partial'), tone: 'warning' },
  missing: { symbol: '○', label: t('dri.dashboard.missing'), tone: 'danger' },
};

export function createDriDashboard(project: Project): Panel {
  const updatingNote = h('p', { class: 'muted dashboard-note', role: 'status', hidden: true }, t('dri.dashboard.statusBeingWritten'));
  const statusArea = h('div', { class: 'dashboard-stack' });
  const element = h('div', { class: 'dashboard panel-scroll' }, updatingNote, statusArea, createConfluencePages(project).element);
  watchAgentStatus(project.id, 'dri-status.json', parseDriStatus, ({ status, isUpdating }) => {
    updatingNote.hidden = !isUpdating;
    setChildren(
      statusArea,
      buildSummaryCard(status),
      h('div', { class: 'dashboard-row' }, buildSpecsCard(status), buildQuestionsCard(status)),
    );
  });
  return { element };
}

function buildSummaryCard(status: DriStatus | null): HTMLElement {
  return buildCard(
    { title: t('dri.dashboard.featureSummary') },
    status?.summary ? h('p', {}, status.summary) : buildMutedText(t('dri.dashboard.noSummaryYet')),
    status?.updatedAt ? buildMutedText(t('dri.dashboard.updated', { time: formatRelativeTime(status.updatedAt) })) : null,
  );
}

function buildSpecsCard(status: DriStatus | null): HTMLElement {
  const specs = status?.specs ?? [];
  const filledCount = specs.filter((spec) => spec.status === 'filled').length;
  return buildCard(
    {
      title: t('dri.dashboard.specs'),
      count: specs.length > 0 ? t('dri.dashboard.filledCount', { filled: filledCount, total: specs.length }) : null,
    },
    specs.length === 0
      ? buildMutedText(t('dri.dashboard.noSpecYet'))
      : buildCheckList(specs.map((spec) => ({ marker: SPEC_MARKERS[spec.status], text: spec.title, detail: spec.source }))),
  );
}

function buildQuestionsCard(status: DriStatus | null): HTMLElement {
  const questions = status?.questions ?? [];
  const openQuestions = questions.filter((question) => question.status === 'open');
  const answeredQuestions = questions.filter((question) => question.status === 'answered');
  return buildCard(
    { title: t('dri.dashboard.openQuestions'), count: openQuestions.length },
    openQuestions.length === 0
      ? buildMutedText(questions.length === 0 ? t('dri.dashboard.noQuestionYet') : t('dri.dashboard.allAnswered'))
      : buildCheckList(
          openQuestions.map((question) => ({
            marker: { symbol: '?', label: '', tone: 'warning' },
            text: question.question,
            detail: question.owner ? t('dri.dashboard.askOwner', { owner: question.owner }) : '',
          })),
        ),
    answeredQuestions.length > 0
      ? h(
          'details',
          { class: 'answered-questions' },
          h('summary', {}, t('dri.dashboard.answered', { count: answeredQuestions.length })),
          buildCheckList(
            answeredQuestions.map((question) => ({
              marker: { symbol: '✓', label: '', tone: 'success' },
              text: question.question,
              detail: question.answer,
            })),
          ),
        )
      : null,
  );
}

function buildCheckList(
  items: Array<{ marker: { symbol: string; label: string; tone: Tone }; text: string; detail: string }>,
): HTMLElement {
  return h(
    'ul',
    { class: 'check-list' },
    items.map(({ marker, text, detail }) =>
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
        h('span', { class: 'check-text' }, h('span', {}, text), detail ? h('span', { class: 'muted' }, detail) : null),
      ),
    ),
  );
}
