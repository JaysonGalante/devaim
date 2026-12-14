import { devaim } from '#renderer/shared/api.ts';
import { buildButton, buildCard, buildSwitch, h } from '#renderer/shared/dom.ts';
import { formatError, formatFileSize, formatRelativeTime, translateText } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import { renderMarkdown, routeLinksToBrowser } from '#renderer/shared/markdown.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { ReleaseAsset, UpdateCheck, UpdateNextStep, UpdateState } from '#shared/contract';
import { decodeErrorMessage } from '#shared/errors.ts';
import type { SettingsContext } from './settings-context.ts';

type AvailableCheck = Extract<UpdateCheck, { status: 'available' }>;

type Download =
  | { status: 'idle' }
  | { status: 'downloading'; version: string; size: number }
  | { status: 'done'; version: string; nextStep: UpdateNextStep }
  | { status: 'failed'; version: string; error: unknown };

type StartedDownload = Exclude<Download, { status: 'idle' }>;

export function createAboutSection(context: SettingsContext): Panel {
  let state: UpdateState | null = null;
  let isChecking = false;
  let checkError: unknown = null;
  let download: Download = { status: 'idle' };
  let renderedNotes: string | null = null;
  const versionText = h('p', { class: 'muted' });
  const checkButton = buildButton(t('settings.about.checkNow'), checkNow);
  const summary = h('p', { class: 'update-summary', role: 'status' });
  const checkedAt = h('p', { class: 'field-hint' });
  const notes = h('div', { class: 'markdown-body update-notes' });
  routeLinksToBrowser(notes);
  const downloadButton = buildButton(t('settings.about.downloadAndInstall'), downloadUpdate, { variant: 'primary', size: 'regular' });
  const releaseLink = h('button', { class: 'link-button', type: 'button', onClick: openRelease }, t('settings.about.seeRelease'));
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
    h('h2', { class: 'settings-section-title' }, t('settings.about.title')),
    versionText,
    buildSwitch({
      id: 'update-check-automatic',
      label: t('settings.about.autoCheck'),
      hint: t('settings.about.autoCheckHint'),
      checked: context.getSettings().isUpdateCheckAutomatic,
      onChange: (isChecked) => context.saveSettings({ isUpdateCheckAutomatic: isChecked }),
    }),
    buildCard({ title: t('settings.about.updates'), actions: [checkButton] }, summary, checkedAt, releaseArea),
  );
  devaim.onUpdateChecked((nextState) => {
    state = nextState;
    checkError = null;
    render();
  });
  return { element, onShow: refresh };

  async function refresh(): Promise<void> {
    try {
      state = await devaim.fetchUpdateState();
      render();
    } catch (error) {
      updateText(summary, formatError(error));
    }
  }

  function render(): void {
    if (!state) return;
    const { currentVersion, check } = state;
    updateText(versionText, t('settings.about.currentVersion', { version: currentVersion }));
    updateText(summary, describeSummary(check));
    summary.classList.toggle('form-error', !isChecking && (Boolean(checkError) || check?.status === 'failed'));
    updateText(checkedAt, check ? t('settings.about.checked', { time: formatRelativeTime(check.checkedAt) }) : '');
    checkButton.disabled = isChecking;
    releaseArea.hidden = check?.status !== 'available';
    if (check?.status === 'available') renderRelease(check);
  }

  function describeSummary(check: UpdateCheck | null): string {
    if (isChecking) return t('settings.about.checking');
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
      state = await devaim.checkForUpdate();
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
      download = { status: 'done', version, nextStep: await devaim.downloadUpdate() };
    } catch (error) {
      download = { status: 'failed', version, error };
    }
    render();
  }

  function openRelease(): void {
    if (state?.check?.status === 'available') void devaim.openExternal(state.check.release.url);
  }
}

function describeCheck(check: UpdateCheck | null): string {
  switch (check?.status) {
    case undefined:
      return t('settings.about.neverChecked');
    case 'up-to-date':
      return t('settings.about.upToDate');
    case 'available':
      return t('settings.about.updateAvailable', { version: check.release.version });
    case 'needs-github-cli':
      return t('settings.about.needsGithubCli');
    case 'no-access':
      return t('settings.about.noReadAccess', { repo: check.repo });
    case 'failed':
      return t('settings.about.checkFailed', { message: translateText(decodeErrorMessage(check.errorMessage)) });
  }
}

function describeDownloadStatus(installer: ReleaseAsset | null, download: StartedDownload | null): string {
  if (!installer) return t('errors.updates.noInstaller');
  return download ? describeDownload(download) : '';
}

function describeDownload(download: StartedDownload): string {
  if (download.status === 'downloading') return t('settings.about.downloading', { size: formatFileSize(download.size) });
  if (download.status === 'failed') return formatError(download.error);
  if (download.nextStep === 'replace-app-image') return t('settings.about.appImageHint');
  return t('settings.about.installHint');
}

function updateText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}
