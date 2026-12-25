import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import type { OpencodeGateway } from '#main/agents/application/ports.ts';
import { itParam } from '#test-support/it-param.ts';
import { BUNDLED_OPENCODE } from '#test-support/opencode-api-spec.ts';
import { OPENCODE_PROGRAMS, createOpencodeHome, writeMcpConfig } from '#test-support/opencode-home.ts';
import { createDemoRepository, createTemporaryDirectory, runGit } from '#test-support/temporary.ts';

const OPUS = { providerID: 'anthropic', id: 'claude-opus-5-5', variant: 'high' };
const GPT_5 = { providerID: 'openai', id: 'gpt-5', variant: 'low' };
const OPTIONS = { timeout: 30_000 };
// OpenCode orders the sessions by their last change, in milliseconds.
const BETWEEN_SESSIONS_MS = 5;

interface ConfigEdit {
  title: string;
  // Prepares the config with the server 'old', and gives back the edit that leaves only the server 'new'.
  prepare(folders: { configDirectory: string; project: string }): () => void;
}

const CONFIG_EDITS: ConfigEdit[] = [
  {
    title: 'the global config',
    prepare({ configDirectory }) {
      writeMcpConfig(configDirectory, ['old']);
      return () => writeMcpConfig(configDirectory, ['new']);
    },
  },
  {
    title: 'the config of the project',
    prepare({ project }) {
      writeMcpConfig(project, ['old']);
      return () => writeMcpConfig(project, ['new']);
    },
  },
  {
    title: 'a config that is a symlink',
    prepare({ project }) {
      const dotfiles = createTemporaryDirectory();
      writeMcpConfig(dotfiles, ['old']);
      fs.symlinkSync(path.join(dotfiles, 'opencode.json'), path.join(project, 'opencode.json'));
      return () => writeMcpConfig(dotfiles, ['new']);
    },
  },
  {
    title: 'the config of a project whose folder is a symlink',
    prepare({ project }) {
      const folder = createTemporaryDirectory();
      writeMcpConfig(folder, ['old']);
      fs.rmdirSync(project);
      fs.symlinkSync(folder, project);
      return () => writeMcpConfig(folder, ['new']);
    },
  },
  {
    title: 'a global config whose folder is a symlink',
    prepare({ configDirectory }) {
      const dotfiles = createTemporaryDirectory();
      writeMcpConfig(dotfiles, ['old']);
      fs.mkdirSync(path.dirname(configDirectory), { recursive: true });
      fs.symlinkSync(dotfiles, configDirectory);
      return () => writeMcpConfig(dotfiles, ['new']);
    },
  },
  {
    title: 'a project folder deleted, then made again',
    prepare({ project }) {
      writeMcpConfig(project, ['old']);
      return () => {
        fs.rmSync(project, { recursive: true });
        writeMcpConfig(project, ['new']);
      };
    },
  },
];

const listServerNames = async (opencode: OpencodeGateway, directory: string) =>
  Object.keys(await opencode.fetchMcpServers(directory)).sort();

// The helper server lives long, and OpenCode keeps what it reads: these tests change what it has read.
describe('the calls for a project on the helper server', () => {
  itParam(
    'read at once an edit of ${value.title}, on ${value.name}',
    CONFIG_EDITS.flatMap((edit) => OPENCODE_PROGRAMS.map((program) => ({ ...edit, ...program }))),
    async ({ prepare, binaryPath }) => {
      const { opencode, configDirectory } = createOpencodeHome(binaryPath);
      const project = path.join(createTemporaryDirectory(), 'project');
      fs.mkdirSync(project);
      const edit = prepare({ configDirectory, project });
      const before = await listServerNames(opencode, project);
      edit();

      const after = await listServerNames(opencode, project);

      assert.deepEqual({ before, after }, { before: ['old'], after: ['new'] });
    },
    OPTIONS,
  );

  it('read at once an edit of a secret file that the config names, on the bundled OpenCode', OPTIONS, async () => {
    const { opencode } = createOpencodeHome(BUNDLED_OPENCODE);
    const project = createTemporaryDirectory();
    const sentry = { type: 'remote', url: 'https://sentry.example.test/mcp', headers: { Authorization: '{file:./token}' } };
    fs.writeFileSync(path.join(project, 'opencode.json'), JSON.stringify({ mcp: { servers: { sentry } } }));
    fs.writeFileSync(path.join(project, 'token'), 'old');
    const before = await opencode.fetchMcpServers(project);
    fs.writeFileSync(path.join(project, 'token'), 'new');

    const after = await opencode.fetchMcpServers(project);

    assert.deepEqual(
      { before, after },
      {
        before: { sentry: { ...sentry, headers: { Authorization: 'old' } } },
        after: { sentry: { ...sentry, headers: { Authorization: 'new' } } },
      },
    );
  });

  itParam(
    'read the config while a sign-in waits for the browser, which goes on, on ${value.name}',
    OPENCODE_PROGRAMS,
    async ({ binaryPath }) => {
      const { opencode } = createOpencodeHome(binaryPath, { DEVAIM_FAKE_OAUTH_COMPLETE_DELAY_MS: 'never' });
      const signIn = await opencode.startProviderOAuth('openai', 'chatgpt-token-sharing');

      await opencode.fetchMcpServers(createTemporaryDirectory());

      const { status } = await signIn.poll();
      await signIn.cancel();
      signIn.close();
      assert.equal(status, 'pending');
    },
    OPTIONS,
  );

  itParam(
    'read two projects many times at the same time, each with its own config, on ${value.name}',
    OPENCODE_PROGRAMS,
    async ({ binaryPath }) => {
      const { opencode } = createOpencodeHome(binaryPath);
      const [acme, beta] = [createTemporaryDirectory(), createTemporaryDirectory()];
      writeMcpConfig(acme, ['acme']);
      writeMcpConfig(beta, ['beta']);

      const readings = await Promise.all([acme, beta, acme, beta, acme, beta].map((project) => listServerNames(opencode, project)));

      assert.deepEqual(readings, [['acme'], ['beta'], ['acme'], ['beta'], ['acme'], ['beta']]);
    },
    OPTIONS,
  );

  itParam(
    'create a session in the real path of the project, with its model, for the agent to resume, on ${value.name}',
    OPENCODE_PROGRAMS,
    async ({ binaryPath }) => {
      const { opencode, startAgentServer } = createOpencodeHome(binaryPath);
      const agent = await startAgentServer();
      const project = createTemporaryDirectory();
      const link = path.join(createTemporaryDirectory(), 'link');
      fs.symlinkSync(project, link);

      const sessionId = await opencode.createSession(link, OPUS);

      const { location, model } = await agent.session.get({ sessionID: sessionId });
      assert.deepEqual({ directory: location.directory, model }, { directory: project, model: OPUS });
    },
    OPTIONS,
  );

  itParam(
    'see the model that the agent gave its session meanwhile, on ${value.name}',
    OPENCODE_PROGRAMS,
    async ({ binaryPath }) => {
      const { opencode, startAgentServer } = createOpencodeHome(binaryPath);
      const sessionId = await opencode.createSession(createTemporaryDirectory(), OPUS);
      const agent = await startAgentServer();
      await agent.session.switchModel({ sessionID: sessionId, model: GPT_5 });
      const seenModels: unknown[] = [];

      await opencode.updateSessionModel(sessionId, (current) => (seenModels.push(current), OPUS));

      const { model } = await agent.session.get({ sessionID: sessionId });
      assert.deepEqual({ seenModels, model }, { seenModels: [GPT_5], model: OPUS });
    },
    OPTIONS,
  );

  itParam(
    'list the last sessions of a repository and its worktrees, without those of the sub-agents and of other folders, on ${value.name}',
    OPENCODE_PROGRAMS,
    async ({ binaryPath }) => {
      const { opencode, startAgentServer } = createOpencodeHome(binaryPath);
      const agent = await startAgentServer();
      const { repoPath, worktreeDir } = createDemoRepository(createTemporaryDirectory());
      const worktree = path.join(worktreeDir, 'fix');
      runGit(repoPath, 'worktree', 'add', '-q', '-b', 'fix', worktree);
      const createSession = async (directory: string) => {
        await setTimeout(BETWEEN_SESSIONS_MS);
        return opencode.createSession(directory, null);
      };
      const first = await createSession(repoPath);
      const ofWorktree = await createSession(worktree);
      await agent.session.create({ parentID: first });
      await createSession(createTemporaryDirectory());
      await setTimeout(BETWEEN_SESSIONS_MS);
      const last = await agent.session.create({ location: { directory: repoPath }, title: 'Monday release' });

      const sessions = await opencode.listSessions(repoPath, 20);

      assert.deepEqual(
        {
          folders: sessions.map(({ id, directory }) => [id, directory]),
          titles: sessions.map(({ title }) => title),
          lastTwoFromWorktree: (await opencode.listSessions(worktree, 2)).map(({ id }) => id),
        },
        {
          folders: [
            [last.id, repoPath],
            [ofWorktree, worktree],
            [first, repoPath],
          ],
          titles: ['Monday release', undefined, undefined],
          lastTwoFromWorktree: [last.id, ofWorktree],
        },
      );
    },
    OPTIONS,
  );

  itParam(
    'list the sessions of the new project at once when the origin of the repository changes, on ${value.name}',
    OPENCODE_PROGRAMS,
    async ({ binaryPath }) => {
      const { opencode } = createOpencodeHome(binaryPath);
      const { repoPath } = createDemoRepository(createTemporaryDirectory());
      const ofOldOrigin = await opencode.createSession(repoPath, null);
      const before = await opencode.listSessions(repoPath, 20);
      runGit(repoPath, 'remote', 'set-url', 'origin', 'https://github.com/acme/other.git');
      const ofNewOrigin = await opencode.createSession(repoPath, null);

      const sessions = await opencode.listSessions(repoPath, 20);

      assert.deepEqual(
        { before: before.map(({ id }) => id), after: sessions.map(({ id }) => id) },
        { before: [ofOldOrigin], after: [ofNewOrigin] },
      );
    },
    OPTIONS,
  );

  it('list a session that the user archived in OpenCode, with the time of that change, on the bundled OpenCode', OPTIONS, async () => {
    const { opencode, startAgentServer } = createOpencodeHome(BUNDLED_OPENCODE);
    const project = createTemporaryDirectory();
    const sessionId = await opencode.createSession(project, null);
    const agent = await startAgentServer();
    await agent.session.update({ sessionID: sessionId, archived: true });
    const { time } = await agent.session.get({ sessionID: sessionId });

    const sessions = await opencode.listSessions(project, 20);

    assert.deepEqual(
      { sessions: sessions.map(({ id, updated }) => [id, updated]), isChanged: time.updated > time.created },
      { sessions: [[sessionId, time.updated]], isChanged: true },
    );
  });

  itParam(
    'delete a session with those of its sub-agents, once, on ${value.name}',
    OPENCODE_PROGRAMS,
    async ({ binaryPath }) => {
      const { opencode, startAgentServer } = createOpencodeHome(binaryPath);
      const agent = await startAgentServer();
      const project = createTemporaryDirectory();
      const [deleted, kept] = [await opencode.createSession(project, null), await opencode.createSession(project, null)];
      const { id: ofSubAgent } = await agent.session.create({ parentID: deleted });

      await opencode.deleteSession(deleted);

      const sessions = await opencode.listSessions(project, 20);
      assert.deepEqual(
        sessions.map(({ id }) => id),
        [kept],
      );
      await assert.rejects(() => agent.session.get({ sessionID: ofSubAgent }), { name: 'SessionNotFoundError' });
      await assert.rejects(() => opencode.deleteSession(deleted), {
        message: `OpenCode answered 404 for /api/session/${deleted}: Session not found: ${deleted}`,
      });
    },
    OPTIONS,
  );

  itParam(
    'fail for a folder that does not exist, on ${value.name}',
    OPENCODE_PROGRAMS,
    async ({ binaryPath }) => {
      const { opencode } = createOpencodeHome(binaryPath);
      const missing = path.join(createTemporaryDirectory(), 'missing');

      const act = () => opencode.createSession(missing, null);

      await assert.rejects(act, { code: 'ENOENT' });
      await assert.rejects(() => opencode.fetchMcpServers(missing), { code: 'ENOENT' });
      await assert.rejects(() => opencode.listSessions(missing, 20), { code: 'ENOENT' });
    },
    OPTIONS,
  );
});
