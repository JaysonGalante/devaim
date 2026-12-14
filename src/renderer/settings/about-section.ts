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
  const checkButton = buildButton(t('Check now'), checkNow);
  const summary = h('p', { class: 'update-summary', role: 'status' });
  const checkedAt = h('p', { class: 'field-hint' });
  const notes = h('div', { class: 'markdown-body update-notes' });
  routeLinksToBrowser(notes);
  const downloadButton = buildButton(t('Download and install'), downloadUpdate, { variant: 'primary', size: 'regular' });
  const releaseLink = h('button', { class: 'link-button', type: 'button', onClick: openRelease }, t('See the release on GitHub'));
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
    h('h2', { class: 'settings-section-title' }, t('About')),
    versionText,
    buildSwitch({
      id: 'update-check-automatic',
      label: t('Check for updates automatically'),
      hint: t('devaim checks at start and once a day, with your GitHub CLI sign-in.'),
      checked: context.getSettings().isUpdateCheckAutomatic,
      onChange: (isChecked) => context.saveSettings({ isUpdateCheckAutomatic: isChecked }),
    }),
    buildCard({ title: t('Updates'), actions: [checkButton] }, summary, checkedAt, releaseArea),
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
    updateText(versionText, t('You use devaim {version}.', { version: currentVersion }));
    updateText(summary, describeSummary(check));
    summary.classList.toggle('form-error', !isChecking && (Boolean(checkError) || check?.status === 'failed'));
    updateText(checkedAt, check ? t('Checked {time}', { time: formatRelativeTime(check.checkedAt) }) : '');
    checkButton.disabled = isChecking;
    releaseArea.hidden = check?.status !== 'available';
    if (check?.status === 'available') renderRelease(check);
  }

  function describeSummary(check: UpdateCheck | null): string {
    if (isChecking) return t('Checking for updates…');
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
      return t('devaim has not checked for updates yet.');
    case 'up-to-date':
      return t('devaim is up to date.');
    case 'available':
      return t('devaim {version} is out.', { version: check.release.version });
    case 'needs-github-cli':
      return t('The check needs the GitHub CLI, signed in. See Settings → Accounts.');
    case 'no-access':
      return t('Your GitHub account cannot read {repo}. Ask for access, or sign in with another account.', { repo: check.repo });
    case 'failed':
      return t('The check failed: {message}', { message: translateText(decodeErrorMessage(check.errorMessage)) });
  }
}

function describeDownloadStatus(installer: ReleaseAsset | null, download: StartedDownload | null): string {
  if (!installer) return t('This release has no installer for your system.');
  return download ? describeDownload(download) : '';
}

function describeDownload(download: StartedDownload): string {
  if (download.status === 'downloading') return t('Downloading {size}…', { size: formatFileSize(download.size) });
  if (download.status === 'failed') return formatError(download.error);
  if (download.nextStep === 'replace-app-image') return t('Replace your devaim AppImage with this one, then restart devaim.');
  return t('Install it, then restart devaim.');
}

function updateText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}
