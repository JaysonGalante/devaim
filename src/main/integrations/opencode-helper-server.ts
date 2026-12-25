import { buildHelperConfigContent } from '#main/agents/domain/helper-config.ts';
import { waitAtMost } from '#main/shared/infrastructure/wait-at-most.ts';
import { type OpencodeServerApi, type OpencodeServerSession, OpencodeTimeoutError } from './opencode-server.ts';
import { type SharedOpencodeServer, createSharedOpencodeServer } from './shared-opencode-server.ts';

// The helper takes about 300 MB, and starts again in less than half a second.
const IDLE_STOP_MS = 10 * 60_000;
// A little more than the time that a server gets to end by itself before devaim kills it.
const CLOSE_TIMEOUT_MS = 4_000;
const JUST_STARTED_MS = 5_000;

export interface OpencodeHelperLease {
  run<Result>(call: (api: OpencodeServerApi) => Promise<Result>): Promise<Result>;
  release(): void;
}

// The one OpenCode server that devaim keeps for its own calls: it only reads and prepares, and never runs a prompt or a
// tool. It ends after a while without a call, and the next call starts it again. devaim never reloads it, as OpenCode
// then forgets the sign-ins that wait for the browser: it replaces it. The next call starts a new server, and the old one
// ends after its last call.
export interface OpencodeHelperServer {
  // Runs a call on the helper. A call that needs a config of OpenCode gives it, and the others take the last one given, or
  // the initial one.
  use<Result>(call: (api: OpencodeServerApi) => Promise<Result>, configContent?: string): Promise<Result>;
  // Keeps the helper for several calls that need the same server, such as a sign-in in the browser, until its release.
  lease(): Promise<OpencodeHelperLease>;
  // The reason is for the log.
  replace(reason: string): void;
  // Replaces the server, for what OpenCode reads only when it starts. A server that has just started stays: it has read it.
  refresh(): void;
  close(): Promise<void>;
}

export function createOpencodeHelperServer({
  environment,
  fetchInitialConfigContent,
  start,
}: {
  environment(): Record<string, string>;
  // The config for the calls made before one gives its own. Without it, the first call that gives one replaces the server.
  fetchInitialConfigContent(): Promise<string>;
  start(environment: Record<string, string>): Promise<OpencodeServerSession>;
}): OpencodeHelperServer {
  const servers = new Set<SharedOpencodeServer>();
  let current: { server: SharedOpencodeServer; launchKey: string; startedAt: number } | null = null;
  let lastConfigContent: string | null = null;
  let startReason = 'first call';
  let isClosed = false;

  const retire = (server: SharedOpencodeServer, reason: string) => {
    if (current?.server === server) {
      current = null;
      startReason = reason;
    }
    server.retire();
  };

  const startServer = (launchEnvironment: Record<string, string>): SharedOpencodeServer => {
    const session = start(launchEnvironment);
    logStart(session, startReason);
    const server = createSharedOpencodeServer(session, { idleMs: IDLE_STOP_MS, onIdle: () => retire(server, 'after an idle stop') });
    servers.add(server);
    void server.ended.then(() => {
      retire(server, 'the last one ended');
      servers.delete(server);
    });
    return server;
  };

  const findConfigContent = async (): Promise<string> => {
    if (lastConfigContent !== null) return lastConfigContent;
    // The calls that need no config, such as the sign-ins, still work when devaim cannot build it.
    const initialConfigContent = await fetchInitialConfigContent().catch(() => '{}');
    return lastConfigContent ?? initialConfigContent;
  };

  const findServer = (configContent: string): SharedOpencodeServer => {
    if (isClosed) throw new Error('devaim has closed the helper server of OpenCode.');
    lastConfigContent = configContent;
    const launchEnvironment = { ...environment(), OPENCODE_CONFIG_CONTENT: buildHelperConfigContent(configContent) };
    const launchKey = JSON.stringify(launchEnvironment);
    if (current && current.launchKey !== launchKey) retire(current.server, 'new environment or config');
    current ??= { server: startServer(launchEnvironment), launchKey, startedAt: Date.now() };
    return current.server;
  };

  const lease = async (configContent?: string): Promise<OpencodeHelperLease> => {
    const server = findServer(configContent ?? (await findConfigContent()));
    const { api, release } = await server.lease();
    return {
      release,
      async run(call) {
        try {
          return await call(api);
        } catch (error) {
          // One server that hangs would otherwise fail every later call, until devaim restarts.
          if (error instanceof OpencodeTimeoutError) retire(server, 'no answer in time');
          throw error;
        }
      },
    };
  };

  const replace = (reason: string) => {
    if (current) retire(current.server, reason);
  };

  return {
    async use(call, configContent) {
      const { run, release } = await lease(configContent);
      try {
        return await run(call);
      } finally {
        release();
      }
    },

    lease: () => lease(),

    replace,

    refresh() {
      if (current && Date.now() - current.startedAt >= JUST_STARTED_MS) replace('refresh of the models');
    },

    async close() {
      isClosed = true;
      await waitAtMost(Promise.all([...servers].map((server) => server.stop())), CLOSE_TIMEOUT_MS);
    },
  };
}

function logStart(session: Promise<OpencodeServerSession>, reason: string): void {
  const startedAt = performance.now();
  session.then(
    () => console.debug(`OpenCode helper server: started in ${Math.round(performance.now() - startedAt)} ms (${reason})`),
    () => {},
  );
}
