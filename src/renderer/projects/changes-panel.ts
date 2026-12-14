import { devaim } from '#renderer/shared/api.ts';
import { buildButton, buildErrorText, buildToolbar, h, setChildren, setText } from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { ChangedFile, Project } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';

const REFRESH_INTERVAL_MS = 5000;
const MAX_DIFF_LINES = 4000;
const STATUS_LABELS: Record<string, Text> = {
  M: text('projects.changes.modified'),
  A: text('projects.changes.added'),
  D: text('projects.changes.deleted'),
  R: text('projects.changes.renamed'),
  C: text('projects.changes.copied'),
  U: text('projects.changes.untracked'),
};

export function createChangesPanel(project: Project): Panel {
  let files: ChangedFile[] = [];
  let selectedPath: string | null = null;
  const summary = h('span', { class: 'muted' });
  const fileList = h('ul', { class: 'file-list', 'aria-label': text('projects.changes.filesLabel') });
  const diffView = h('pre', { class: 'diff-view', tabindex: '0', 'aria-label': text('projects.changes.diffLabel') });
  const element = h(
    'div',
    { class: 'changes-panel' },
    buildToolbar(text('projects.changes.title'), summary, buildButton(text('common.refresh'), refresh, { variant: 'quiet' })),
    h('div', { class: 'changes-body' }, fileList, diffView),
  );
  setInterval(() => {
    if (element.offsetParent !== null) refresh();
  }, REFRESH_INTERVAL_MS);
  return { element, onShow: refresh };

  async function refresh(): Promise<void> {
    try {
      files = await devaim.listChanges(project.id);
    } catch (error) {
      setText(summary, formatError(error));
      return;
    }
    setText(
      summary,
      files.length === 0
        ? text('projects.changes.noChange')
        : text(files.length === 1 ? 'projects.changes.changedFile' : 'projects.changes.changedFiles', { count: files.length }),
    );
    renderFileList();
    const selectedFile = files.find((file) => file.path === selectedPath);
    if (selectedFile) showDiff(selectedFile);
    else if (files.length === 0) setChildren(diffView, h('span', { class: 'muted' }, text('projects.changes.clean')));
  }

  function renderFileList(): void {
    setChildren(
      fileList,
      files.map((file) =>
        h(
          'li',
          {},
          h(
            'button',
            {
              class: `file-item${file.path === selectedPath ? ' is-selected' : ''}`,
              type: 'button',
              title: file.path,
              onClick: () => selectFile(file),
            },
            h('span', { class: `file-status status-${file.status}`, title: STATUS_LABELS[file.status] ?? file.status }, file.status),
            h('span', { class: 'file-path' }, file.path),
          ),
        ),
      ),
    );
  }

  function selectFile(file: ChangedFile): void {
    selectedPath = file.path;
    renderFileList();
    showDiff(file);
  }

  async function showDiff(file: ChangedFile): Promise<void> {
    try {
      const lines = (await devaim.fetchDiff(project.id, file)).split('\n');
      setChildren(
        diffView,
        lines.slice(0, MAX_DIFF_LINES).map((line) => h('span', { class: classifyDiffLine(line) }, `${line}\n`)),
        lines.length > MAX_DIFF_LINES
          ? h('span', { class: 'diff-meta' }, text('projects.changes.moreLines', { count: lines.length - MAX_DIFF_LINES }))
          : null,
      );
    } catch (error) {
      setChildren(diffView, buildErrorText(error));
    }
  }
}

function classifyDiffLine(line: string): string {
  if (line.startsWith('@@')) return 'diff-hunk';
  if (/^(diff |index |\+\+\+ |--- )/.test(line)) return 'diff-meta';
  if (line.startsWith('+')) return 'diff-added';
  if (line.startsWith('-')) return 'diff-removed';
  return 'diff-context';
}
