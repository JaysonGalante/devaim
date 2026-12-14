import type { Release } from '#shared/contract';
import { generateNumber } from './sequence.ts';

export function generateRelease(overrides: Partial<Release> = {}): Release {
  const version = overrides.version ?? `0.${generateNumber()}.0`;
  return {
    tag: `v${version}`,
    version,
    notes: '### Added\n\n- A new feature.',
    url: `https://github.com/JaysonGalante/devaim/releases/tag/v${version}`,
    assets: [
      { name: `devaim-${version}-arm64.dmg`, size: 205_000_000 },
      { name: `devaim-${version}-x86_64.AppImage`, size: 160_000_000 },
      { name: `devaim_${version}_amd64.deb`, size: 110_000_000 },
    ],
    ...overrides,
  };
}
