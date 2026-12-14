import { type NotificationDependencies, notifyUser } from '#main/notifications/application/notify-user.ts';
import { buildUpdateAvailableNotificationDraft } from '#main/notifications/domain/notification.ts';
import { DEVAIM_REPOSITORY } from '#main/shared/domain/devaim-repository.ts';
import type { UpdateCheck, UpdateState } from '#shared/contract';
import { encodeErrorMessage } from '#shared/errors.ts';
import { type InstallTarget, findInstallerAsset } from '../domain/installer.ts';
import { isUpdateCheckDue } from '../domain/update-schedule.ts';
import { isNewerVersion } from '../domain/version.ts';
import type { PowerEvents, ReleaseSource, UpdateCheckStore } from './ports.ts';

const UPDATE_CHECK_TICK_MS = 60 * 60 * 1000;

export interface UpdateCheckDependencies extends NotificationDependencies {
  releases: ReleaseSource;
  updateChecks: UpdateCheckStore;
  currentVersion: string;
  installTarget: InstallTarget;
  now(): Date;
}

export function startUpdateCheck(dependencies: UpdateCheckDependencies & { power: PowerEvents }): NodeJS.Timeout {
  const check = () =>
    checkForUpdateWhenDue(dependencies).catch((error: Error) => console.warn(`The update check failed: ${error.message}`));
  void check();
  dependencies.power.onResume(check);
  return setInterval(check, UPDATE_CHECK_TICK_MS);
}

export async function checkForUpdateWhenDue(dependencies: UpdateCheckDependencies): Promise<void> {
  if (!dependencies.settings.fetch().isUpdateCheckAutomatic) return;
  if (!isUpdateCheckDue(dependencies.updateChecks.fetchLast(), dependencies.now())) return;
  const { check } = await checkLatestRelease(dependencies);
  if (check?.status === 'available') notifyUserOfRelease(dependencies, check.release.version);
}

export async function checkForUpdate(dependencies: UpdateCheckDependencies): Promise<UpdateState> {
  const state = await checkLatestRelease(dependencies);
  if (state.check?.status === 'available') dependencies.updateChecks.saveSeenVersion(state.check.release.version);
  return state;
}

export function fetchUpdateState({ updateChecks, currentVersion }: UpdateCheckDependencies): UpdateState {
  return { currentVersion, check: updateChecks.fetchLast() };
}

function notifyUserOfRelease(dependencies: UpdateCheckDependencies, version: string): void {
  if (dependencies.updateChecks.fetchSeenVersion() === version) return;
  dependencies.updateChecks.saveSeenVersion(version);
  notifyUser(dependencies, buildUpdateAvailableNotificationDraft(version));
}

async function checkLatestRelease(dependencies: UpdateCheckDependencies): Promise<UpdateState> {
  dependencies.updateChecks.saveLast(await computeUpdateCheck(dependencies));
  const state = fetchUpdateState(dependencies);
  dependencies.notify('updateChecked', state);
  return state;
}

async function computeUpdateCheck({ releases, currentVersion, installTarget, now }: UpdateCheckDependencies): Promise<UpdateCheck> {
  const checkedAt = now().toISOString();
  if (!releases.isInstalled()) return { status: 'needs-github-cli', checkedAt };
  try {
    const answer = await releases.fetchLatestRelease(DEVAIM_REPOSITORY);
    if (answer.status === 'signed-out') return { status: 'needs-github-cli', checkedAt };
    if (answer.status === 'no-access') return { status: 'no-access', repo: DEVAIM_REPOSITORY, checkedAt };
    if (!isNewerVersion(answer.release.version, currentVersion)) return { status: 'up-to-date', checkedAt };
    return { status: 'available', release: answer.release, installer: findInstallerAsset(answer.release.assets, installTarget), checkedAt };
  } catch (error) {
    return { status: 'failed', errorMessage: encodeErrorMessage(error), checkedAt };
  }
}
