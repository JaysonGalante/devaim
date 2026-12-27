export interface RunningSystem {
  version: string;
  isPackaged: boolean;
  platform: string;
  systemVersion: string;
  arch: string;
  electronVersion: string;
}

// The first line of each start. A start without an end before it tells that the last run crashed in code that no
// JavaScript sees, such as the terminals, or that the system killed it.
export function describeStart({ version, isPackaged, platform, systemVersion, arch, electronVersion }: RunningSystem): string {
  const source = isPackaged ? '' : ' from its source code';
  return `devaim ${version} starts${source}, on ${platform} ${systemVersion} ${arch}, with Electron ${electronVersion}.`;
}

export const END_LINE = 'devaim ends.';
