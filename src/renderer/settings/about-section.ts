import { buildButton, buildCard, buildSwitch, h, updateText } from '#renderer/shared/dom.ts';
import { formatError, formatFileSize, formatRelativeTime } from '#renderer/shared/format.ts';
import { renderMarkdown, routeLinksToBrowser } from '#renderer/shared/markdown.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import { checkForUpdate, readUpdateState } from '#renderer/updates/index.ts';
import type { ReleaseAsset, UpdateCheck, UpdateNextStep, UpdateState } from '#shared/contract';
import { decodeErrorMessage } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import type { SettingsContext } from './settings-context.ts';

type AvailableCheck = Extract<UpdateCheck, { status: 'available' }>;

type Download =
  | { status: 'idle' }
  | { status: 'downloading'; version: string; size: number }
  | { status: 'done'; version: string; nextStep: UpdateNextStep }
  | { status: 'failed'; version: string; error: unknown };

type StartedDownload = Exclude<Download, { status: 'idle' }>;

export function createAboutSection(context: SettingsContext): Panel {
  const data = windowData();
  let state: UpdateState | null = null;
  let isChecking = false;
  let checkError: unknown = null;
  let download: Download = { status: 'idle' };
  let renderedNotes: string | null = null;
  const versionText = h('p', { class: 'muted' });
  const checkButton = buildButton(text('settings.about.checkNow'), checkNow);
  const summary = h('p', { class: 'update-summary', role: 'status' });
  const checkedAt = h('p', { class: 'field-hint' });
  const notes = h('div', { class: 'markdown-body update-notes' });
  routeLinksToBrowser(notes);
  const downloadButton = buildButton(text('settings.about.downloadAndInstall'), downloadUpdate, { variant: 'primary', size: 'regular' });
  const releaseLink = h('button', { class: 'link-button', type: 'button', onClick: openRelease }, text('settings.about.seeRelease'));
  const downloadStatus = h('p', { class: 'field-hint', role: 'status' });
  const releaseArea = h(
    'div',
    { class: 'update-release', hidden: true },
    notes,
    h('div', { class: 'form-actions' }, downloadButton, releaseLink, downloadStatus),
  );
  const element = h(
    'div',
    { class: 'settings-section' },
    h('h2', { class: 'settings-section-title' }, text('settings.about.title')),
    versionText,
    buildSwitch({
      id: 'update-check-automatic',
      label: text('settings.about.autoCheck'),
      hint: text('settings.about.autoCheckHint'),
      checked: context.getSettings().isUpdateCheckAutomatic,
      onChange: (isChecked) => context.saveSettings({ isUpdateCheckAutomatic: isChecked }),
    }),
    buildCard({ title: text('settings.about.updates'), actions: [checkButton] }, summary, checkedAt, releaseArea),
  );
  data.updates.onUpdateChecked((nextState) => {
    state = nextState;
    checkError = null;
    render();
  });
  return { element, onShow: refresh };

  async function refresh(): Promise<void> {
    try {
      state = await readUpdateState(data);
      render();
    } catch (error) {
      updateText(summary, formatError(error));
    }
  }

  function render(): void {
    if (!state) return;
    const { currentVersion, check } = state;
    updateText(versionText, text('settings.about.currentVersion', { version: currentVersion }));
    updateText(summary, describeSummary(check));
    summary.classList.toggle('form-error', !isChecking && (Boolean(checkError) || check?.status === 'failed'));
    updateText(checkedAt, check ? text('settings.about.checked', { time: formatRelativeTime(check.checkedAt) }) : '');
    checkButton.disabled = isChecking;
    releaseArea.hidden = check?.status !== 'available';
    if (check?.status === 'available') renderRelease(check);
  }

  function describeSummary(check: UpdateCheck | null): Text {
    if (isChecking) return text('settings.about.checking');
    if (checkError) return formatError(checkError);
    return describeCheck(check);
  }

  function renderRelease({ release, installer }: AvailableCheck): void {
    if (renderedNotes !== release.notes) {
      renderMarkdown(notes, release.notes, { headingOffset: 1 });
      renderedNotes = release.notes;
    }
    const currentDownload = download.status !== 'idle' && download.version === release.version ? download : null;
    downloadButton.hidden = !installer;
    downloadButton.setAttribute('aria-disabled', String(currentDownload?.status === 'downloading'));
    updateText(downloadStatus, describeDownloadStatus(installer, currentDownload));
    downloadStatus.classList.toggle('form-error', currentDownload?.status === 'failed');
  }

  async function checkNow(): Promise<void> {
    isChecking = true;
    checkError = null;
    render();
    try {
      state = await checkForUpdate(data);
    } catch (error) {
      checkError = error;
    } finally {
      isChecking = false;
      render();
    }
  }

  async function downloadUpdate(): Promise<void> {
    if (state?.check?.status !== 'available' || !state.check.installer || download.status === 'downloading') return;
    const { version } = state.check.release;
    download = { status: 'downloading', version, size: state.check.installer.size };
    render();
    try {
      download = { status: 'done', version, nextStep: await data.updates.downloadUpdate() };
    } catch (error) {
      download = { status: 'failed', version, error };
    }
    render();
  }

  function openRelease(): void {
    if (state?.check?.status === 'available') void data.desktop.openExternal(state.check.release.url);
  }
}

function describeCheck(check: UpdateCheck | null): Text {
  switch (check?.status) {
    case undefined:
      return text('settings.about.neverChecked');
    case 'up-to-date':
      return text('settings.about.upToDate');
    case 'available':
      return text('settings.about.updateAvailable', { version: check.release.version });
    case 'needs-github-cli':
      return text('settings.about.needsGithubCli');
    case 'no-access':
      return text('settings.about.noReadAccess', { repo: check.repo });
    case 'failed':
      return text('settings.about.checkFailed', { message: decodeErrorMessage(check.errorMessage) });
  }
}

function describeDownloadStatus(installer: ReleaseAsset | null, download: StartedDownload | null): Text | string {
  if (!installer) return text('errors.updates.noInstaller');
  return download ? describeDownload(download) : '';
}

function describeDownload(download: StartedDownload): Text {
  if (download.status === 'downloading') return text('settings.about.downloading', { size: formatFileSize(download.size) });
  if (download.status === 'failed') return formatError(download.error);
  if (download.nextStep === 'replace-app-image') return text('settings.about.appImageHint');
  return text('settings.about.installHint');
}
