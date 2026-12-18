import { readChanges, readDiff } from '#renderer/git/index.ts';
import { buildButton, buildErrorText, buildToolbar, h, setChildren, setText } from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import { trackLatestCall } from '#renderer/shared/latest-call.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { windowData } from '#renderer/shared/window-data.ts';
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

export interface ChangesPanel extends Panel {
  update(project: Project): void;
}

export function createChangesPanel(initialProject: Project): ChangesPanel {
  let project = initialProject;
  let files: ChangedFile[] = [];
  let selectedPath: string | null = null;
  let selectedWorktreePath = initialProject.worktreePath;
  const branchSelect = h('select', {
    class: 'select select-narrow',
    'aria-label': text('projects.changes.branchLabel'),
    hidden: true,
    onChange: () => {
      selectedWorktreePath = branchSelect.value;
      selectedPath = null;
      setChildren(diffView);
      void refresh();
    },
  });
  const summary = h('span', { class: 'muted' });
  const fileList = h('ul', { class: 'file-list', 'aria-label': text('projects.changes.filesLabel') });
  const diffView = h('pre', { class: 'diff-view', tabindex: '0', 'aria-label': text('projects.changes.diffLabel') });
  const element = h(
    'div',
    { class: 'changes-panel' },
    buildToolbar(text('projects.changes.title'), branchSelect, summary, buildButton(text('common.refresh'), refresh, { variant: 'quiet' })),
    h('div', { class: 'changes-body' }, fileList, diffView),
  );
  renderBranchPicker();
  setInterval(() => {
    if (element.offsetParent !== null) void refresh();
  }, REFRESH_INTERVAL_MS);
  return {
    element,
    onShow: refresh,
    update(nextProject) {
      project = nextProject;
      renderBranchPicker();
      if (element.offsetParent !== null) void refresh();
    },
  };

  function listBranchOptions(): Array<{ branch: string; worktreePath: string; label: string }> {
    const raw = [
      { branch: project.branch, worktreePath: project.worktreePath },
      ...(project.branches ?? []).filter((entry) => entry.worktreePath !== project.worktreePath),
    ];
    const counts = new Map<string, number>();
    for (const option of raw) counts.set(option.branch, (counts.get(option.branch) ?? 0) + 1);
    return raw.map((option) => {
      const isDuplicate = (counts.get(option.branch) ?? 0) > 1;
      const folder =
        option.worktreePath
          .replace(/[/\\]+$/, '')
          .split(/[/\\]/)
          .at(-1) ?? option.worktreePath;
      return { ...option, label: isDuplicate ? `${option.branch} (${folder})` : option.branch };
    });
  }

  function renderBranchPicker(): void {
    const options = listBranchOptions();
    if (!options.some((option) => option.worktreePath === selectedWorktreePath)) {
      selectedWorktreePath = project.worktreePath;
      selectedPath = null;
      setChildren(diffView);
    }
    branchSelect.hidden = options.length <= 1;
    setChildren(
      branchSelect,
      options.map((option) =>
        h('option', { value: option.worktreePath, selected: option.worktreePath === selectedWorktreePath }, option.label),
      ),
    );
  }

  async function refresh(): Promise<void> {
    const isLatest = trackLatestCall(fileList);
    const requestedWorktree = selectedWorktreePath;
    try {
      const nextFiles = await readChanges(windowData(), project.id, requestedWorktree);
      if (!isLatest() || selectedWorktreePath !== requestedWorktree) return;
      files = nextFiles;
    } catch (error) {
      if (!isLatest() || selectedWorktreePath !== requestedWorktree) return;
      files = [];
      renderFileList();
      setText(summary, formatError(error));
      setChildren(diffView, buildErrorText(error));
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
    if (selectedFile) {
      void showDiff(selectedFile);
    } else if (files.length === 0) {
      setChildren(diffView, h('span', { class: 'muted' }, text('projects.changes.clean')));
    } else {
      setChildren(diffView);
    }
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
    void showDiff(file);
  }

  async function showDiff(file: ChangedFile): Promise<void> {
    const isLatest = trackLatestCall(diffView);
    const requestedWorktree = selectedWorktreePath;
    try {
      const lines = (await readDiff(windowData(), project.id, file, requestedWorktree)).split('\n');
      if (!isLatest() || selectedWorktreePath !== requestedWorktree) return;
      setChildren(
        diffView,
        lines.slice(0, MAX_DIFF_LINES).map((line) => h('span', { class: classifyDiffLine(line) }, `${line}\n`)),
        lines.length > MAX_DIFF_LINES
          ? h('span', { class: 'diff-meta' }, text('projects.changes.moreLines', { count: lines.length - MAX_DIFF_LINES }))
          : null,
      );
    } catch (error) {
      if (!isLatest() || selectedWorktreePath !== requestedWorktree) return;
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
