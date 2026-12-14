export function resolveUserShell(platform: NodeJS.Platform, variables: NodeJS.ProcessEnv): string {
  return variables.SHELL || (platform === 'darwin' ? '/bin/zsh' : '/bin/bash');
}
