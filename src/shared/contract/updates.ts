export interface ReleaseAsset {
  name: string;
  size: number;
}

export interface Release {
  tag: string;
  version: string;
  notes: string;
  url: string;
  assets: ReleaseAsset[];
}

export type UpdateCheck =
  | { status: 'up-to-date'; checkedAt: string }
  | { status: 'available'; release: Release; installer: ReleaseAsset | null; checkedAt: string }
  | { status: 'needs-github-cli'; checkedAt: string }
  | { status: 'no-access'; repo: string; checkedAt: string }
  | { status: 'failed'; errorMessage: string; checkedAt: string };

export type UpdateNextStep = 'install' | 'replace-app-image';

export interface UpdateState {
  currentVersion: string;
  check: UpdateCheck | null;
}
