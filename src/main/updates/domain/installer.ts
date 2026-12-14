import type { ReleaseAsset } from '#shared/contract';

const INSTALLER_SUFFIXES: Partial<Record<NodeJS.Platform, { appImage: string; package: string }>> = {
  darwin: { appImage: '-arm64.dmg', package: '-arm64.dmg' },
  linux: { appImage: '.AppImage', package: '_amd64.deb' },
};

export interface InstallTarget {
  platform: NodeJS.Platform;
  isAppImage: boolean;
}

export function findInstallerAsset(assets: ReleaseAsset[], { platform, isAppImage }: InstallTarget): ReleaseAsset | null {
  const suffixes = INSTALLER_SUFFIXES[platform];
  if (!suffixes) return null;
  const suffix = isAppImage ? suffixes.appImage : suffixes.package;
  return assets.find(({ name }) => name.endsWith(suffix)) ?? null;
}
