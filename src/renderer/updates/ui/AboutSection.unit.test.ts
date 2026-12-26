import { screen } from '@testing-library/vue';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UpdateCheck, UpdateState } from '#shared/contract';
import { UserFacingError, encodeErrorMessage } from '#shared/errors.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { generateRelease } from '#test-support/generators/release.ts';
import { generateAvailableCheck, generateUpdateState } from '#test-support/generators/update-state.ts';
import { REFRESH_BUTTON_PLACE, cloneWithRefreshButtonPlace, describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import type { InstallerDownload } from '../domain/installer-download.ts';
import AboutSection from './AboutSection.vue';

const NOW = Date.parse('2026-12-19T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const CHECKED_AT = new Date(NOW - 2 * HOUR_MS).toISOString();
const CHANGELOG_URL = 'https://github.com/JaysonGalante/devaim/blob/main/CHANGELOG.md';
const RELEASE = generateRelease({
  version: '0.7.0',
  notes: `### Added\n\n- A new feature.\n\nSee the [full changelog](${CHANGELOG_URL}).`,
  assets: [{ name: 'devaim_0.7.0_amd64.deb', size: 110_000_000 }],
});
const NEVER_CHECKED = generateUpdateState();
const UP_TO_DATE = generateUpdateState({ check: { status: 'up-to-date', checkedAt: CHECKED_AT } });
const AVAILABLE = generateUpdateState({ check: generateAvailableCheck({ release: RELEASE, checkedAt: CHECKED_AT }) });
const NO_INSTALLER = generateUpdateState({ check: generateAvailableCheck({ release: RELEASE, installer: null, checkedAt: CHECKED_AT }) });
const FAILED = generateUpdateState({
  check: { status: 'failed', errorMessage: encodeErrorMessage(new Error('gh crashed')), checkedAt: CHECKED_AT },
});
const NEEDS_GITHUB_CLI = generateUpdateState({ check: { status: 'needs-github-cli', checkedAt: CHECKED_AT } });
const NO_ACCESS = generateUpdateState({ check: { status: 'no-access', repo: 'JaysonGalante/devaim', checkedAt: CHECKED_AT } });
const INCOMPLETE = new UserFacingError('errors.updates.incompleteDownload', { name: 'devaim_0.7.0_amd64.deb' });

interface Props {
  state: UpdateState | undefined;
  readError: Error | null;
  readAt: number;
  isChecking: boolean;
  checkError: Error | null;
  download: InstallerDownload | null;
  automaticCheckError: Error | null;
  isUpdateCheckAutomatic: boolean;
}

function drawSection(props: Partial<Props> = {}, { language = 'en' }: { language?: Language } = {}) {
  const allProps: Props = {
    state: AVAILABLE,
    readError: null,
    readAt: NOW,
    isChecking: false,
    checkError: null,
    download: null,
    automaticCheckError: null,
    isUpdateCheckAutomatic: true,
    ...props,
  };
  return renderComponent(AboutSection, { props: allProps }, { language });
}

// The markup the old section drew (settings/about-section.ts, deleted when the section moved to Vue), captured in each
// state from the old section. The look of the section holds as long as the Vue one draws the same markup.
const OLD_NOTES =
  '<h4>Added</h4>\n<ul>\n<li>A new feature.</li>\n</ul>\n' + `<p>See the <a href="${CHANGELOG_URL}">full changelog</a>.</p>\n`;

interface OldCard {
  version?: string;
  summary?: string;
  isSummaryError?: boolean;
  checked?: string;
  // The release area, shown when the last check found a release: the notes drawn, the attributes of the download
  // button, and the download status.
  release?: { buttonAttributes: string; status?: string; isStatusError?: boolean };
}

function drawOldSection({
  version = 'You use devaim 0.6.0.',
  summary = '',
  isSummaryError = false,
  checked = 'Checked 2 hours ago',
  release,
}: OldCard): string {
  return [
    `<div class="settings-section"><h2 class="settings-section-title">About</h2><p class="muted">${version}</p>`,
    '<div class="card switch-row"><label for="update-check-automatic" class="connector-text">',
    '<span class="connector-name">Check for updates automatically</span>',
    '<span class="muted">devaim checks at start and once a day, with your GitHub CLI sign-in.</span></label>',
    '<input id="update-check-automatic" class="switch" type="checkbox" role="switch"></div>',
    `<section class="card"><div class="card-header"><h3 class="card-title">Updates</h3>${REFRESH_BUTTON_PLACE}</div>`,
    `<p class="update-summary${isSummaryError ? ' form-error' : ''}" role="status">${summary}</p>`,
    `<p class="field-hint">${checked}</p>`,
    `<div class="update-release"${release ? '' : ' hidden=""'}><div class="markdown-body update-notes">${release ? OLD_NOTES : ''}</div>`,
    `<div class="form-actions"><button class="button button-primary" type="button"${release?.buttonAttributes ?? ''}>Download and install</button>`,
    '<button class="link-button" type="button">See the release on GitHub</button>',
    `<p class="field-hint${release?.isStatusError ? ' form-error' : ''}" role="status">${release?.status ?? ''}</p></div></div>`,
    '</section></div>',
  ].join('');
}

// The changes the user approved: the hint describes the switch rather than naming it with the label, a status line
// under the switch says why its last change was not saved, and the notes are an article.
function withApprovedChanges(section: Element): Element {
  const switchRow = section.querySelector('.switch-row');
  switchRow?.querySelector('.muted')?.setAttribute('id', 'an id');
  switchRow?.querySelector('.muted')?.setAttribute('aria-hidden', 'true');
  switchRow?.querySelector('input')?.setAttribute('aria-describedby', 'an id');
  const status = document.createElement('p');
  status.className = 'field-hint';
  status.setAttribute('role', 'status');
  switchRow?.after(status);
  const notes = section.querySelector('.update-notes');
  const article = document.createElement('article');
  article.className = 'markdown-body update-notes';
  article.append(...(notes?.childNodes ?? []));
  notes?.replaceWith(article);
  return section;
}

// The changes that keep the look and what a screen reader says: the summary takes the class of a strong status, of the
// same style, and the download button, when available, has no aria-disabled rather than a false one.
function withInvisibleChanges(section: Element): Element {
  section.querySelector('.update-summary')?.classList.replace('update-summary', 'status-strong');
  const downloadButton = section.querySelector('.button-primary');
  if (downloadButton?.getAttribute('aria-disabled') === 'false') downloadButton.removeAttribute('aria-disabled');
  return section;
}

const withoutGeneratedIds = (name: string, value: string) => (['id', 'for', 'aria-describedby'].includes(name) ? 'an id' : value);

function parse(html: string): Element {
  const template = document.createElement('template');
  template.innerHTML = html;
  const element = template.content.firstElementChild;
  if (!element) throw new Error('The old markup is empty.');
  return element;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('AboutSection', () => {
  it.each<{ label: string; props: Partial<Props>; old: OldCard }>([
    {
      label: 'never checked, with the automatic check off',
      props: { state: NEVER_CHECKED, isUpdateCheckAutomatic: false },
      old: { summary: 'devaim has not checked for updates yet.', checked: '' },
    },
    { label: 'up to date', props: { state: UP_TO_DATE }, old: { summary: 'devaim is up to date.' } },
    {
      label: 'a release found',
      props: { state: AVAILABLE },
      old: { summary: 'devaim 0.7.0 is out.', release: { buttonAttributes: ' aria-disabled="false"' } },
    },
    {
      label: 'a release with no installer for the system',
      props: { state: NO_INSTALLER },
      old: {
        summary: 'devaim 0.7.0 is out.',
        release: { buttonAttributes: ' hidden="" aria-disabled="false"', status: 'This release has no installer for your system.' },
      },
    },
    { label: 'a check that failed', props: { state: FAILED }, old: { summary: 'The check failed: gh crashed', isSummaryError: true } },
    {
      label: 'a check that needs the GitHub CLI',
      props: { state: NEEDS_GITHUB_CLI },
      old: { summary: 'The check needs the GitHub CLI, signed in. See Settings → Accounts.' },
    },
    {
      label: 'a check with no access to the repository',
      props: { state: NO_ACCESS },
      old: { summary: 'Your GitHub account cannot read JaysonGalante/devaim. Ask for access, or sign in with another account.' },
    },
    {
      label: 'a download running',
      props: { download: { status: 'downloading', size: 110_000_000 } },
      old: { summary: 'devaim 0.7.0 is out.', release: { buttonAttributes: ' aria-disabled="true"', status: 'Downloading 110 MB…' } },
    },
    {
      label: 'a download done',
      props: { download: { status: 'done', nextStep: 'install' } },
      old: {
        summary: 'devaim 0.7.0 is out.',
        release: { buttonAttributes: ' aria-disabled="false"', status: 'Install it, then restart devaim.' },
      },
    },
    {
      label: 'a download done, for an AppImage',
      props: { download: { status: 'done', nextStep: 'replace-app-image' } },
      old: {
        summary: 'devaim 0.7.0 is out.',
        release: { buttonAttributes: ' aria-disabled="false"', status: 'Replace your devaim AppImage with this one, then restart devaim.' },
      },
    },
    {
      label: 'a download that failed',
      props: { download: { status: 'failed', error: INCOMPLETE } },
      old: {
        summary: 'devaim 0.7.0 is out.',
        release: {
          buttonAttributes: ' aria-disabled="false"',
          status: 'The download of devaim_0.7.0_amd64.deb is incomplete. Try again.',
          isStatusError: true,
        },
      },
    },
    {
      label: 'a check running',
      props: { state: UP_TO_DATE, isChecking: true },
      old: { summary: 'Checking for updates…' },
    },
    {
      label: 'a check running after a check that failed',
      props: { state: FAILED, isChecking: true },
      old: { summary: 'Checking for updates…' },
    },
    {
      label: 'a check of the window that failed',
      props: { state: UP_TO_DATE, checkError: new Error('gh crashed') },
      old: { summary: 'gh crashed', isSummaryError: true },
    },
    { label: 'before the first read', props: { state: undefined }, old: { version: '', checked: '' } },
    {
      label: 'a first read that failed',
      props: { state: undefined, readError: new Error('The store is locked') },
      old: { version: '', summary: 'The store is locked', checked: '' },
    },
    {
      label: 'a check that failed before the first read, then a read that failed',
      props: { state: undefined, readError: new Error('The store is locked'), checkError: new Error('gh crashed') },
      old: { version: '', summary: 'The store is locked', checked: '' },
    },
    {
      label: 'a check running before the first read',
      props: { state: undefined, isChecking: true },
      old: { version: '', checked: '' },
    },
    {
      label: 'a later read that failed',
      props: { readError: new Error('The store is locked') },
      old: { summary: 'The store is locked', release: { buttonAttributes: ' aria-disabled="false"' } },
    },
  ])('draws the markup of the old section, with the approved and the invisible changes, for $label', ({ props, old }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const { container } = drawSection(props);

    const vue = container.firstElementChild;
    if (!vue) throw new Error('The section drew nothing.');
    expect(describeMarkup(cloneWithRefreshButtonPlace(vue), withoutGeneratedIds)).toEqual(
      describeMarkup(withInvisibleChanges(withApprovedChanges(parse(drawOldSection(old)))), withoutGeneratedIds),
    );
  });

  it('says why the check of the window failed rather than why a read failed', () => {
    drawSection({ state: UP_TO_DATE, checkError: new Error('gh crashed'), readError: new Error('The store is locked') });

    expect(screen.getAllByRole('status').map(({ textContent }) => textContent)).toEqual(['', 'gh crashed']);
  });

  it('shows the switch of the automatic check as the settings hold it, named by its label and described by its hint', () => {
    drawSection({ isUpdateCheckAutomatic: false });

    const automaticCheck = screen.getByRole<HTMLInputElement>('switch', { name: 'Check for updates automatically' });
    const hint = screen.getByText('devaim checks at start and once a day, with your GitHub CLI sign-in.');
    expect({ isChecked: automaticCheck.checked, describedBy: automaticCheck.getAttribute('aria-describedby') }).toEqual({
      isChecked: false,
      describedBy: hint.id,
    });
  });

  it('tells each turn of the switch, and says why the last one was not saved', async () => {
    const view = drawSection({ isUpdateCheckAutomatic: true });

    await userEvent.click(screen.getByRole('switch', { name: 'Check for updates automatically' }));
    await view.rerender({ automaticCheckError: new Error('EACCES: permission denied') });

    expect({
      turns: view.emitted('update:isUpdateCheckAutomatic'),
      status: screen.getAllByRole('status')[0]?.textContent,
    }).toEqual({ turns: [[false]], status: 'EACCES: permission denied' });
  });

  it.each([
    { label: 'after a check', state: UP_TO_DATE },
    { label: 'before the state is read', state: undefined },
  ])('tells Check now, and ignores it while the check runs, keeping its focus, $label', async ({ state }) => {
    const view = drawSection({ state });
    const checkNow = screen.getByRole<HTMLButtonElement>('button', { name: 'Check now' });

    await userEvent.click(checkNow);
    await view.rerender({ isChecking: true });
    await userEvent.click(checkNow);

    expect({
      checks: view.emitted('checkNow'),
      isUnavailable: checkNow.getAttribute('aria-disabled'),
      // Chromium takes the focus off a disabled button (#190).
      isDisabled: checkNow.disabled,
      isTurning: checkNow.classList.contains('is-turning'),
      isFocused: document.activeElement === checkNow,
    }).toEqual({ checks: [[]], isUnavailable: 'true', isDisabled: false, isTurning: true, isFocused: true });
  });

  it('tells Download and install, and ignores it while the download runs, keeping its focus', async () => {
    const view = drawSection({ state: AVAILABLE });
    const downloadButton = screen.getByRole('button', { name: 'Download and install' });
    await userEvent.click(downloadButton);
    await view.rerender({ download: { status: 'downloading', size: 110_000_000 } });

    await userEvent.click(downloadButton);

    expect({
      downloads: view.emitted('download'),
      isBusy: downloadButton.getAttribute('aria-disabled'),
      hasFocus: document.activeElement === downloadButton,
    }).toEqual({
      downloads: [[]],
      isBusy: 'true',
      hasFocus: true,
    });
  });

  it('tells the page of the release and the links of the notes, and follows no link itself', async () => {
    const view = drawSection({ state: AVAILABLE });

    await userEvent.click(screen.getByRole('button', { name: 'See the release on GitHub' }));
    const link = screen.getByRole('link', { name: 'full changelog' });
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click);

    expect({ releases: view.emitted('openRelease'), links: view.emitted('openLink'), isFollowed: !click.defaultPrevented }).toEqual({
      releases: [[]],
      links: [[CHANGELOG_URL]],
      isFollowed: false,
    });
  });

  it('shows the notes of the release under the Updates heading, and hides them when no release is found', async () => {
    const view = drawSection({ state: AVAILABLE });
    const shownHeading = screen.getByRole('heading', { name: 'Added', level: 4 }).textContent;

    await view.rerender({ state: UP_TO_DATE });

    expect({
      shownHeading,
      hiddenHeadings: screen.queryAllByRole('heading', { level: 4 }).length,
      hiddenButtons: screen.queryAllByRole('button', { name: 'Download and install' }).length,
    }).toEqual({ shownHeading: 'Added', hiddenHeadings: 0, hiddenButtons: 0 });
  });

  it.each<{ label: string; change: Partial<Props> }>([
    { label: 'a read', change: { readAt: NOW + HOUR_MS } },
    { label: 'a check that starts', change: { isChecking: true } },
    { label: 'a download that starts', change: { download: { status: 'downloading', size: 110_000_000 } } },
  ])('counts when the check ran from the last time it drew the card: after $label', async ({ change }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const view = drawSection({ state: AVAILABLE });
    vi.setSystemTime(NOW + HOUR_MS);
    await view.rerender({ automaticCheckError: new Error('Not saved') });
    const beforeChange = screen.getByText(/^Checked/).textContent;

    await view.rerender(change);

    expect({ beforeChange, afterChange: screen.getByText(/^Checked/).textContent }).toEqual({
      beforeChange: 'Checked 2 hours ago',
      afterChange: 'Checked 3 hours ago',
    });
  });

  it('speaks the language of the window, the size of the installer included', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    drawSection({ download: { status: 'downloading', size: 110_000_000 } }, { language: 'fr' });

    expect({
      heading: screen.getByRole('heading', { level: 2 }).textContent,
      statuses: screen.getAllByRole('status').map(({ textContent }) => textContent),
      checked: screen.getByText(/^Vérifié/).textContent,
    }).toEqual({
      heading: 'À propos',
      statuses: ['', 'devaim 0.7.0 est disponible.', 'Téléchargement de 110\u202fMo…'],
      checked: 'Vérifié il y a 2 heures',
    });
  });

  it('fails on a check whose status it does not know, naming the check', () => {
    const unknown = generateUpdateState({ check: { status: 'paused', checkedAt: CHECKED_AT } as unknown as UpdateCheck });

    expect(() => drawSection({ state: unknown })).toThrow(`No case handles {"status":"paused","checkedAt":"${CHECKED_AT}"}.`);
  });

  it('has no accessibility violations', async () => {
    const { container } = drawSection({ state: AVAILABLE, download: { status: 'failed', error: INCOMPLETE } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
