import { after } from 'node:test';
import type { OpencodeGateway } from '#main/agents/application/ports.ts';
import { createOpencodeCli } from '#main/integrations/opencode-cli.ts';
import { FAKE_OPENCODE } from './fake-binaries.ts';
import { createTemporaryDirectory } from './temporary.ts';

// OpenCode as devaim uses it, on the fake one. Its helper server ends with the test, which would otherwise never finish.
export function createTestOpencode({
  binaryPath = FAKE_OPENCODE,
  homedir = createTemporaryDirectory(),
  environment = () => ({}),
  fetchInitialConfigContent = async () => '{}',
}: Partial<Parameters<typeof createOpencodeCli>[0]> = {}): OpencodeGateway {
  const opencode = createOpencodeCli({ binaryPath, homedir, environment, fetchInitialConfigContent });
  after(() => opencode.close());
  return opencode;
}
