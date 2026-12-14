import type { Release, UpdateCheck } from '#shared/contract';

export type LatestReleaseAnswer = { status: 'found'; release: Release } | { status: 'signed-out' } | { status: 'no-access' };

export interface DownloadedAsset {
  filePath: string;
  size: number;
}

export interface ReleaseSource {
  isInstalled(): boolean;
  fetchLatestRelease(repo: string): Promise<LatestReleaseAnswer>;
  downloadReleaseAsset(request: { repo: string; tag: string; assetName: string; directory: string }): Promise<DownloadedAsset>;
}

export interface PowerEvents {
  onResume(listener: () => void): void;
}

export interface UpdateCheckStore {
  fetchLast(): UpdateCheck | null;
  saveLast(check: UpdateCheck): void;
  fetchSeenVersion(): string | null;
  saveSeenVersion(version: string): void;
}

export interface InstallerFiles {
  createVersionDirectory(version: string): string;
  deleteOtherVersions(version: string): void;
  open(filePath: string): Promise<void>;
  showExecutableInFolder(filePath: string): void;
}
