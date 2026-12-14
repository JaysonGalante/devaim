import path from 'node:path';

const CLAUDE_COMMAND = 'claude';

export function resolveClaudeExecutable({
  searchPath,
  homedir,
  fetchNpmGlobalPrefix,
  isExecutable,
}: {
  searchPath: string;
  homedir: string;
  fetchNpmGlobalPrefix: () => string | null;
  isExecutable: (filePath: string) => boolean;
}): string | null {
  const searchPathCandidates = searchPath
    .split(path.delimiter)
    .filter(Boolean)
    .map((directory) => path.join(directory, CLAUDE_COMMAND));
  const nativeInstallerPath = path.join(homedir, '.local', 'bin', CLAUDE_COMMAND);
  const foundPath = [...searchPathCandidates, nativeInstallerPath].find(isExecutable);
  if (foundPath) return foundPath;
  const npmGlobalPrefix = fetchNpmGlobalPrefix();
  const npmGlobalPath = npmGlobalPrefix ? path.join(npmGlobalPrefix, 'bin', CLAUDE_COMMAND) : null;
  return npmGlobalPath && isExecutable(npmGlobalPath) ? npmGlobalPath : null;
}
