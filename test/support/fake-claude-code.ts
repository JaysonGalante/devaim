import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FAKE_CLAUDE_CODE_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'claude-code', 'claude');

const RECORD_FILE_NAME = 'claude-calls.jsonl';

export interface FakeClaudeCall {
  args: string[];
  hasAnthropicApiKey: boolean;
}

export function createFakeClaudeCode(
  directory: string,
  { isSignedIn = true, plan = 'max' as string | null, authMethod = 'claude.ai' } = {},
): string {
  const executablePath = path.join(directory, 'claude');
  const loginPath = path.join(directory, 'claude-login.json');
  const recordPath = path.join(directory, RECORD_FILE_NAME);
  fs.writeFileSync(
    executablePath,
    `#!/bin/bash\nDEVAIM_FAKE_CLAUDE_LOGIN='${loginPath}' DEVAIM_FAKE_CLAUDE_RECORD='${recordPath}' exec '${FAKE_CLAUDE_CODE_PATH}' "$@"\n`,
    { mode: 0o755 },
  );
  if (isSignedIn) signInToFakeClaudeCode(loginPath, { plan, authMethod });
  return executablePath;
}

export function readFakeClaudeCalls(executablePath: string): FakeClaudeCall[] {
  const recordPath = path.join(path.dirname(executablePath), RECORD_FILE_NAME);
  if (!fs.existsSync(recordPath)) return [];
  return fs
    .readFileSync(recordPath, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as FakeClaudeCall);
}

export function installFakeClaudeCode(homePath: string): string {
  const executablePath = path.join(homePath, '.local', 'bin', 'claude');
  fs.mkdirSync(path.dirname(executablePath), { recursive: true });
  fs.symlinkSync(FAKE_CLAUDE_CODE_PATH, executablePath);
  return executablePath;
}

export function signInToFakeClaudeCode(loginPath: string, { plan = 'max' as string | null, authMethod = 'claude.ai' } = {}): void {
  fs.writeFileSync(
    loginPath,
    JSON.stringify({
      loggedIn: true,
      authMethod,
      apiProvider: 'firstParty',
      email: 'demo@acme.dev',
      orgName: 'Acme',
      ...(plan && { subscriptionType: plan }),
    }),
  );
}

export function buildFakeClaudeInstaller(): string {
  return [
    '#!/bin/bash',
    'set -e',
    'mkdir -p "$HOME/.local/bin"',
    `ln -sf '${FAKE_CLAUDE_CODE_PATH}' "$HOME/.local/bin/claude"`,
    'echo "Claude Code successfully installed!"',
    'echo "  Location: ~/.local/bin/claude"',
    '',
  ].join('\n');
}
