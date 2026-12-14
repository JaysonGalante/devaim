import { DEVAIM_REPOSITORY } from '#main/shared/domain/devaim-repository.ts';
import type { UpdateNextStep } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import type { InstallTarget } from '../domain/installer.ts';
import type { InstallerFiles, ReleaseSource, UpdateCheckStore } from './ports.ts';

export interface UpdateDownloadDependencies {
  releases: ReleaseSource;
  updateChecks: UpdateCheckStore;
  installerFiles: InstallerFiles;
  installTarget: InstallTarget;
}

export async function downloadUpdate({
  releases,
  updateChecks,
  installerFiles,
  installTarget,
}: UpdateDownloadDependencies): Promise<UpdateNextStep> {
  const check = updateChecks.fetchLast();
  if (check?.status !== 'available') throw new Error('No newer release to download.');
  const { release, installer: asset } = check;
  if (!asset) throw new UserFacingError('This release has no installer for your system.');
  const installer = await releases.downloadReleaseAsset({
    repo: DEVAIM_REPOSITORY,
    tag: release.tag,
    assetName: asset.name,
    directory: installerFiles.createVersionDirectory(release.version),
  });
  if (installer.size !== asset.size) throw new UserFacingError('The download of {name} is incomplete. Try again.', { name: asset.name });
  installerFiles.deleteOtherVersions(release.version);
  if (installTarget.isAppImage) {
    installerFiles.showExecutableInFolder(installer.filePath);
    return 'replace-app-image';
  }
  await installerFiles.open(installer.filePath);
  return 'install';
}
