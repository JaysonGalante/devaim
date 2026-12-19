import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { NOTIFICATION_KINDS, type NotificationKind } from '#shared/contract';
import type { MessageKey } from '#shared/i18n/text.ts';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';
import { createProjectFromAssignedIssue, startNewProject } from './support/project-steps.ts';
import { openSettingsSection } from './support/settings-steps.ts';
import { waitUntil } from './support/wait-until.ts';

const BUG_ISSUE = { number: 101, title: 'CSV invite ignores the new users limit' };
const KIND_LABELS: Record<NotificationKind, MessageKey> = {
  'scheduled-task': 'settings.notifications.scheduledTasks',
  'investigation-done': 'settings.notifications.investigationDone',
  'agent-done': 'settings.notifications.agentDone',
  error: 'settings.notifications.errors',
  'update-available': 'settings.notifications.updateAvailable',
};

describe('notifications', () => {
  it('lists the investigation that the agent marked as done, and opens its project', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await startNewProject(devaim);
    await createProjectFromAssignedIssue(devaim, { issueTitle: BUG_ISSUE.title, typeLabel: 'domain.projectTypes.bug.label' });
    await leaveProject(devaim);
    const { worktreePath } = devaim.fetchProject(BUG_ISSUE.number);

    fs.writeFileSync(path.join(worktreePath, '.devaim', 'investigation-status.json'), JSON.stringify({ status: 'done', confidence: 85 }));

    await devaim.page.getByRole('button', { name: 'Notifications (unread: 1)' }).click();
    await devaim.page.getByRole('button', { name: /^Unread: Investigation done/ }).click();
    await devaim.page.getByRole('tab', { name: 'Dashboard' }).waitFor();
  });

  it('shows switched off in Settings → Notifications the kinds the settings mute, saves each switch the user turns, and shows it when the section opens again', async () => {
    const devaim = await launchDevaim({ settings: { mutedNotificationKinds: ['error'] } });
    after(() => devaim.close());

    await openSettingsSection(devaim, devaim.t('common.notifications'));
    const shown = await readNotificationSwitches(devaim);
    await findNotificationSwitch(devaim, 'investigation-done').click();
    await waitUntil(() => readStoredMutedKinds(devaim).includes('investigation-done'));
    const storedAfterMute = readStoredMutedKinds(devaim);
    await openSettingsSection(devaim, devaim.t('settings.appearance.title'));
    await openSettingsSection(devaim, devaim.t('common.notifications'));
    const shownAgain = await readNotificationSwitches(devaim);
    await findNotificationSwitch(devaim, 'error').click();
    await waitUntil(() => !readStoredMutedKinds(devaim).includes('error'));

    assert.deepEqual(
      { shown, storedAfterMute, shownAgain, storedAfterUnmute: readStoredMutedKinds(devaim) },
      {
        shown: { 'scheduled-task': true, 'investigation-done': true, 'agent-done': true, error: false, 'update-available': true },
        storedAfterMute: ['error', 'investigation-done'],
        shownAgain: { 'scheduled-task': true, 'investigation-done': false, 'agent-done': true, error: false, 'update-available': true },
        storedAfterUnmute: ['investigation-done'],
      },
    );
  });
});

function findNotificationSwitch(devaim: DevaimSession, kind: NotificationKind) {
  return devaim.page.getByRole('switch', { name: devaim.t(KIND_LABELS[kind]), exact: true });
}

async function readNotificationSwitches(devaim: DevaimSession): Promise<Record<string, boolean>> {
  return Object.fromEntries(
    await Promise.all(NOTIFICATION_KINDS.map(async (kind) => [kind, await findNotificationSwitch(devaim, kind).isChecked()])),
  );
}

function readStoredMutedKinds(devaim: DevaimSession): string[] {
  const settings = JSON.parse(fs.readFileSync(path.join(devaim.rootPath, 'user-data', 'settings.json'), 'utf8')) as {
    mutedNotificationKinds?: string[];
  };
  return settings.mutedNotificationKinds ?? [];
}

async function leaveProject(devaim: DevaimSession): Promise<void> {
  await devaim.page.getByRole('button', { name: 'Settings', exact: true }).click();
}
