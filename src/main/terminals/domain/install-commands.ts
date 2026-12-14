type InstallKind = 'gcloud-install' | 'ollama-install';

const INSTALL_COMMANDS: Record<'macos' | 'linux', Record<InstallKind, { command: string; args: string[] }>> = {
  macos: {
    'gcloud-install': { command: 'brew', args: ['install', '--cask', 'gcloud-cli'] },
    'ollama-install': { command: 'brew', args: ['install', 'ollama'] },
  },
  linux: {
    'gcloud-install': { command: 'sudo', args: ['snap', 'install', 'google-cloud-cli', '--classic'] },
    'ollama-install': {
      command: 'sh',
      args: [
        '-c',
        'command -v curl > /dev/null || { echo "Install curl first: sudo apt install curl"; exit 1; }; script=$(curl -fsSL https://ollama.com/install.sh) && printf "%s" "$script" | sh',
      ],
    },
  },
};

export function buildInstallCommand(kind: InstallKind, platform: NodeJS.Platform) {
  return INSTALL_COMMANDS[platform === 'darwin' ? 'macos' : 'linux'][kind];
}
