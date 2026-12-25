import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { type DevaimSession, answerNextConfirmation, launchDevaim, listShownConfirmations } from './support/launch-devaim.ts';
import { openSettingsSection } from './support/settings-steps.ts';
import { waitUntil } from './support/wait-until.ts';

const HOUR_MS = 60 * 60 * 1000;
const SESSION_READ = JSON.stringify(['GET', '/api/session']);
const RELEASE_SESSION = { id: 'ses_release', title: 'Scheduled: Monday release', directory: '/Users/demo/code/acme' };
const UNTITLED_SESSION = { id: 'ses_untitled', directory: '/Users/demo/code/billing' };
const NEW_SESSION = { id: 'ses_new', title: 'Fix the CSV import', directory: '/Users/demo/code/acme' };
const LATER_SESSION = { id: 'ses_later', title: 'Review the release notes', directory: '/Users/demo/code/acme' };

// What the History reads of a session of OpenCode, which has no title until its first prompt.
interface FakeSession {
  id: string;
  title?: string;
  time: { created: number; updated: number };
  location: { directory: string };
}

describe('Settings → History', () => {
  it('lists the OpenCode sessions with their folder and when they were updated, and finds them by the search', async () => {
    const { devaim } = await launchWithSessions([
      buildSession(RELEASE_SESSION, 2 * HOUR_MS),
      buildSession(UNTITLED_SESSION, 3 * 24 * HOUR_MS),
    ]);
    const [untitled, empty] = [devaim.t('settings.history.untitledSession'), devaim.t('settings.history.empty')];
    const texts = [
      ...[RELEASE_SESSION.title, RELEASE_SESSION.directory, '2 hours ago'],
      ...[untitled, UNTITLED_SESSION.directory, '3 days ago', empty],
    ];

    await openHistory(devaim);
    await devaim.page.getByText(RELEASE_SESSION.title, { exact: true }).waitFor();
    const shown = await countShownTexts(devaim, texts);
    await searchSessions(devaim, 'billing');
    await devaim.page.getByText(RELEASE_SESSION.title, { exact: true }).waitFor({ state: 'detached' });
    const shownForBilling = await countShownTexts(devaim, texts);
    await searchSessions(devaim, 'nothing like this');
    await devaim.page.getByText(empty, { exact: true }).waitFor();
    const shownForNothing = await countShownTexts(devaim, texts);

    assert.deepEqual(
      { shown, shownForBilling, shownForNothing },
      {
        shown: {
          [RELEASE_SESSION.title]: 1,
          [RELEASE_SESSION.directory]: 1,
          '2 hours ago': 1,
          [untitled]: 1,
          [UNTITLED_SESSION.directory]: 1,
          '3 days ago': 1,
        },
        shownForBilling: { [untitled]: 1, [UNTITLED_SESSION.directory]: 1, '3 days ago': 1 },
        shownForNothing: { [empty]: 1 },
      },
    );
  });

  it('reads the sessions once each time the section is shown, and when the user asks to refresh', async () => {
    const { devaim, sessionsPath, countSessionReads } = await launchWithSessions([buildSession(RELEASE_SESSION, 2 * HOUR_MS)]);
    const texts = [RELEASE_SESSION.title, NEW_SESSION.title, LATER_SESSION.title, '2 hours ago', 'just now'];
    await openHistory(devaim);
    await devaim.page.getByText(RELEASE_SESSION.title, { exact: true }).waitFor();
    const readsOnFirstShow = countSessionReads();

    addSession(sessionsPath, buildSession(NEW_SESSION, 0));
    await chooseSection(devaim, devaim.t('settings.appearance.title'));
    await chooseSection(devaim, devaim.t('settings.history.title'));
    await devaim.page.getByText(NEW_SESSION.title, { exact: true }).waitFor();
    const shownAgain = await countShownTexts(devaim, texts);
    const readsOnShowAgain = countSessionReads();
    addSession(sessionsPath, buildSession(LATER_SESSION, 0));
    await devaim.page.getByRole('button', { name: devaim.t('common.refresh'), exact: true }).click();
    await devaim.page.getByText(LATER_SESSION.title, { exact: true }).waitFor();
    const shownAfterRefresh = await countShownTexts(devaim, texts);

    assert.deepEqual(
      { readsOnFirstShow, readsOnShowAgain, readsOnRefresh: countSessionReads(), shownAgain, shownAfterRefresh },
      {
        readsOnFirstShow: 1,
        readsOnShowAgain: 2,
        readsOnRefresh: 3,
        shownAgain: { [RELEASE_SESSION.title]: 1, [NEW_SESSION.title]: 1, '2 hours ago': 1, 'just now': 1 },
        shownAfterRefresh: {
          [RELEASE_SESSION.title]: 1,
          [NEW_SESSION.title]: 1,
          [LATER_SESSION.title]: 1,
          '2 hours ago': 1,
          'just now': 2,
        },
      },
    );
  });

  it('asks before deleting a session, keeps it when the user cancels, and lists the sessions left once it is deleted', async () => {
    const { devaim, sessionsPath } = await launchWithSessions([
      buildSession(RELEASE_SESSION, 2 * HOUR_MS),
      buildSession(UNTITLED_SESSION, 3 * 24 * HOUR_MS),
    ]);
    const [untitled, empty] = [devaim.t('settings.history.untitledSession'), devaim.t('settings.history.empty')];
    const texts = [RELEASE_SESSION.title, untitled, UNTITLED_SESSION.directory, empty];
    await openHistory(devaim);
    await searchSessions(devaim, 'Monday');
    await devaim.page.getByText(UNTITLED_SESSION.directory, { exact: true }).waitFor({ state: 'detached' });

    await answerNextConfirmation(devaim.app, false);
    await findDeleteButton(devaim).click();
    await waitUntil(async () => (await listShownConfirmations(devaim.app)).length > 0);
    const cancelledConfirmations = (await listShownConfirmations(devaim.app)).map(({ message }) => message);
    const shownAfterCancel = await countShownTexts(devaim, texts);
    const storedAfterCancel = readStoredSessionIds(sessionsPath);
    await answerNextConfirmation(devaim.app, true);
    await findDeleteButton(devaim).click();
    await devaim.page.getByText(empty, { exact: true }).waitFor();
    const storedAfterDelete = readStoredSessionIds(sessionsPath);
    await searchSessions(devaim, '');
    await devaim.page.getByText(UNTITLED_SESSION.directory, { exact: true }).waitFor();

    assert.deepEqual(
      {
        cancelledConfirmations,
        shownAfterCancel,
        storedAfterCancel,
        storedAfterDelete,
        shownAfterDelete: await countShownTexts(devaim, texts),
      },
      {
        cancelledConfirmations: [devaim.t('settings.history.deleteConfirm', { title: RELEASE_SESSION.title })],
        shownAfterCancel: { [RELEASE_SESSION.title]: 1 },
        storedAfterCancel: [RELEASE_SESSION.id, UNTITLED_SESSION.id],
        storedAfterDelete: [UNTITLED_SESSION.id],
        shownAfterDelete: { [untitled]: 1, [UNTITLED_SESSION.directory]: 1 },
      },
    );
  });
});

describe('Settings → History, when a deletion fails', () => {
  it('keeps the sessions and the focus, and says why above them until the sessions are read again', async () => {
    const { devaim, sessionsPath } = await launchWithSessions([
      buildSession(RELEASE_SESSION, 2 * HOUR_MS),
      buildSession(UNTITLED_SESSION, 3 * 24 * HOUR_MS),
    ]);
    const texts = [RELEASE_SESSION.title, devaim.t('settings.history.untitledSession'), devaim.t('settings.history.empty')];
    await openHistory(devaim);
    await searchSessions(devaim, 'Monday');
    await devaim.page.getByText(UNTITLED_SESSION.directory, { exact: true }).waitFor({ state: 'detached' });
    const alert = devaim.page.getByRole('alert');

    fs.chmodSync(sessionsPath, 0o444);
    try {
      await answerNextConfirmation(devaim.app, true);
      await findDeleteButton(devaim).click();
      await alert.waitFor();
    } finally {
      fs.chmodSync(sessionsPath, 0o644);
    }
    const shownAfterFailure = {
      alert: await alert.textContent(),
      texts: await countShownTexts(devaim, texts),
      isDeleteFocused: await findDeleteButton(devaim).evaluate((button) => button === document.activeElement),
    };
    await devaim.page.getByRole('button', { name: devaim.t('common.refresh'), exact: true }).click();
    await alert.waitFor({ state: 'hidden' });

    assert.deepEqual(
      {
        shownAfterFailure,
        storedAfterFailure: readStoredSessionIds(sessionsPath),
        shownAfterRefresh: await countShownTexts(devaim, texts),
      },
      {
        shownAfterFailure: {
          alert: 'OpenCode answered 500 for /api/session/ses_release: Server failed to handle the request. Check server logs for details.',
          texts: { [RELEASE_SESSION.title]: 1 },
          isDeleteFocused: true,
        },
        storedAfterFailure: [RELEASE_SESSION.id, UNTITLED_SESSION.id],
        shownAfterRefresh: { [RELEASE_SESSION.title]: 1 },
      },
    );
  });
});

// devaim with the fake OpenCode keeping these sessions in a file, and recording its calls, so that a test counts the
// reads of the sessions.
async function launchWithSessions(
  sessions: FakeSession[],
): Promise<{ devaim: DevaimSession; sessionsPath: string; countSessionReads(): number }> {
  const directory = createTemporaryDirectory();
  const sessionsPath = path.join(directory, 'opencode-sessions.json');
  const callsPath = path.join(directory, 'opencode-calls.jsonl');
  fs.writeFileSync(sessionsPath, JSON.stringify(sessions));
  const devaim = await launchDevaim({
    environment: { DEVAIM_FAKE_OPENCODE_SESSIONS: sessionsPath, DEVAIM_FAKE_OPENCODE_RECORD: callsPath },
  });
  after(() => devaim.close());
  const countSessionReads = () =>
    fs.existsSync(callsPath)
      ? fs
          .readFileSync(callsPath, 'utf8')
          .split('\n')
          .filter((line) => line === SESSION_READ).length
      : 0;
  return { devaim, sessionsPath, countSessionReads };
}

// A session updated the given time ago.
function buildSession({ directory, ...session }: { id: string; title?: string; directory: string }, updatedAgoMs: number): FakeSession {
  const updated = Date.now() - updatedAgoMs;
  return { ...session, time: { created: updated, updated }, location: { directory } };
}

// A session OpenCode made outside devaim.
function addSession(sessionsPath: string, session: FakeSession): void {
  fs.writeFileSync(sessionsPath, JSON.stringify([...(JSON.parse(fs.readFileSync(sessionsPath, 'utf8')) as FakeSession[]), session]));
}

function readStoredSessionIds(sessionsPath: string): string[] {
  return (JSON.parse(fs.readFileSync(sessionsPath, 'utf8')) as FakeSession[]).map(({ id }) => id);
}

function openHistory(devaim: DevaimSession): Promise<void> {
  return openSettingsSection(devaim, devaim.t('settings.history.title'));
}

// Shows a section of the open Settings, from its navigation: opening Settings first would show its last section again.
async function chooseSection(devaim: DevaimSession, sectionLabel: string): Promise<void> {
  await devaim.page
    .getByRole('navigation', { name: devaim.t('settings.view.navLabel') })
    .getByRole('button', { name: sectionLabel })
    .click();
}

async function searchSessions(devaim: DevaimSession, query: string): Promise<void> {
  await devaim.page.getByRole('searchbox', { name: devaim.t('settings.history.search'), exact: true }).fill(query);
}

// The only Delete button the History shows once the search leaves one session: the buttons are all named Delete.
function findDeleteButton(devaim: DevaimSession) {
  return devaim.page.getByRole('button', { name: devaim.t('common.delete'), exact: true });
}

// How many times the window shows each of these texts, for those it shows. The sections of Settings shown
// before are in the page too, hidden.
async function countShownTexts(devaim: DevaimSession, texts: string[]): Promise<Record<string, number>> {
  const counts = await Promise.all(
    texts.map(
      async (shownText) => [shownText, await devaim.page.getByText(shownText, { exact: true }).filter({ visible: true }).count()] as const,
    ),
  );
  return Object.fromEntries(counts.filter(([, count]) => count > 0));
}
