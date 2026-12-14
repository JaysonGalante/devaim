import path from 'node:path';

const PLATFORM_NAMES: Partial<Record<NodeJS.Platform, string>> = { win32: 'windows' };

export function buildOpencodeBinaryPath({
  appDirectory,
  platform,
  arch,
}: {
  appDirectory: string;
  platform: NodeJS.Platform;
  arch: string;
}): string {
  const packageName = `cli-${PLATFORM_NAMES[platform] ?? platform}-${arch}`;
  const binaryName = platform === 'win32' ? 'opencode.exe' : 'opencode';
  return path.join(appDirectory, 'node_modules', '@opencode', packageName, 'bin', binaryName);
}
