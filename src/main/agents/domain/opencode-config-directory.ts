import path from 'node:path';

export function resolveOpencodeConfigDirectory(homeDirectory: string, variables: NodeJS.ProcessEnv): string {
  return variables.OPENCODE_CONFIG_DIR || path.join(variables.XDG_CONFIG_HOME || path.join(homeDirectory, '.config'), 'opencode');
}
