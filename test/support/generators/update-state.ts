import type { UpdateCheck, UpdateState } from '#shared/contract';
import { generateRelease } from './release.ts';

export type AvailableCheck = Extract<UpdateCheck, { status: 'available' }>;

export function generateUpdateState(overrides: Partial<UpdateState> = {}): UpdateState {
  return { currentVersion: '0.6.0', check: null, ...overrides };
}

// A check that found a newer release, with the installer of a Debian system.
export function generateAvailableCheck(overrides: Partial<AvailableCheck> = {}): AvailableCheck {
  const release = overrides.release ?? generateRelease();
  return {
    status: 'available',
    release,
    installer: release.assets.find(({ name }) => name.endsWith('.deb')) ?? null,
    checkedAt: '2026-12-18T10:00:00.000Z',
    ...overrides,
  };
}
