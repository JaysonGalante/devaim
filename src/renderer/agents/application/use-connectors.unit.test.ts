import { describe, expect, it, vi } from 'vitest';
import type { InvokeApi, McpServerDraft, McpServerDraftProblem, McpServerSummary, RecommendedConnectorSummary } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateMcpServer, generateRecommendedConnectors } from '#test-support/generators/connectors.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { mcpServersQuery, recommendedConnectorsQuery } from './queries.ts';
import { type Connectors, useConnectors } from './use-connectors.ts';

const SENTRY = generateMcpServer({ name: 'sentry' });
const LAST = generateMcpServer({ name: 'last', type: 'local', canAuthenticate: false });
const SERVERS = [SENTRY, LAST];
const RECOMMENDED = generateRecommendedConnectors();
const DRAFT: McpServerDraft = { name: ' docs ', target: 'https://docs.example/mcp' };
const NAME_TAKEN: McpServerDraftProblem = { field: 'name', message: text('errors.connectors.nameTaken', { name: 'docs' }) };
const IDLE = { failure: null, failures: 0, isSaving: false };

async function setUp(calls: Partial<InvokeApi> = {}) {
  const listMcpServers = vi.fn<() => Promise<McpServerSummary[]>>().mockResolvedValue(SERVERS);
  const listRecommendedConnectors = vi.fn<() => Promise<RecommendedConnectorSummary[]>>().mockResolvedValue(RECOMMENDED);
  const devaim = createFakeDevaim({ listMcpServers, listRecommendedConnectors, ...calls });
  const app = createScreenApp({ devaim });
  const connectors = await app.mountComposable(() => useConnectors());
  await vi.waitFor(() => {
    expect([connectors.servers.value, connectors.recommended.value]).toEqual([SERVERS, RECOMMENDED]);
  });
  return { app, devaim, connectors, listMcpServers, listRecommendedConnectors };
}

function readLists(connectors: Connectors) {
  return { outcome: connectors.outcome.value, outcomeCount: connectors.outcomeCount.value, editForm: connectors.editForm.value };
}

describe('useConnectors', () => {
  it('gives nothing until the servers and the recommended connectors are read, then each, live, and whether it is read', async () => {
    const servers = answerWhenTold<[], McpServerSummary[]>();
    const recommended = answerWhenTold<[], RecommendedConnectorSummary[]>();
    const devaim = createFakeDevaim({ listMcpServers: servers.call, listRecommendedConnectors: recommended.call });
    const app = createScreenApp({ devaim });
    const connectors = await app.mountComposable(() => useConnectors());
    const read = () => ({
      servers: connectors.servers.value,
      isReadingServers: connectors.isReadingServers.value,
      recommended: connectors.recommended.value,
      isReadingRecommended: connectors.isReadingRecommended.value,
    });
    const before = read();

    servers.answers[0]?.resolve(SERVERS);
    recommended.answers[0]?.resolve(RECOMMENDED);
    await vi.waitFor(() => {
      expect(connectors.isReadingRecommended.value).toBe(false);
    });
    const answered = read();
    app.data.queryClient.setQueryData(mcpServersQuery(devaim).queryKey, [LAST]);
    app.data.queryClient.setQueryData(recommendedConnectorsQuery(devaim).queryKey, generateRecommendedConnectors({ isChromeAdded: true }));

    expect({ before, answered, written: read() }).toEqual({
      before: { servers: undefined, isReadingServers: true, recommended: undefined, isReadingRecommended: true },
      answered: { servers: SERVERS, isReadingServers: false, recommended: RECOMMENDED, isReadingRecommended: false },
      written: {
        servers: [LAST],
        isReadingServers: false,
        recommended: generateRecommendedConnectors({ isChromeAdded: true }),
        isReadingRecommended: false,
      },
    });
  });

  it('gives why the servers or the recommended connectors could not be read, until a read works', async () => {
    const listMcpServers = vi.fn().mockRejectedValueOnce(new Error('OpenCode did not answer.')).mockResolvedValue(SERVERS);
    const listRecommendedConnectors = vi.fn().mockRejectedValueOnce(new Error('Unknown.')).mockResolvedValue(RECOMMENDED);
    const app = createScreenApp({ devaim: createFakeDevaim({ listMcpServers, listRecommendedConnectors }) });
    const connectors = await app.mountComposable(() => useConnectors());
    await vi.waitFor(() => {
      expect(connectors.recommendedReadError.value).not.toBeNull();
      expect(connectors.serversReadError.value).not.toBeNull();
    });
    const failed = [connectors.serversReadError.value?.message, connectors.recommendedReadError.value?.message];

    await connectors.readAgain();

    expect({ failed, errors: [connectors.serversReadError.value, connectors.recommendedReadError.value] }).toEqual({
      failed: ['OpenCode did not answer.', 'Unknown.'],
      errors: [null, null],
    });
  });

  it('reads the servers and the recommended connectors again, and waits for both reads', async () => {
    const { connectors, listMcpServers, listRecommendedConnectors } = await setUp();
    listMcpServers.mockResolvedValue([LAST]);
    listRecommendedConnectors.mockResolvedValue(generateRecommendedConnectors({ isChromeAdded: true }));

    await connectors.readAgain();

    expect({
      reads: [listMcpServers.mock.calls.length, listRecommendedConnectors.mock.calls.length],
      servers: connectors.servers.value,
      recommended: connectors.recommended.value,
    }).toEqual({ reads: [2, 2], servers: [LAST], recommended: generateRecommendedConnectors({ isChromeAdded: true }) });
  });

  describe('the form that adds a server', () => {
    it('adds the server, says so with its trimmed name once the servers are read again, and closes the Edit form', async () => {
      const addMcpServer = vi.fn().mockResolvedValue(null);
      const { connectors, listMcpServers } = await setUp({
        addMcpServer,
        deleteMcpServer: vi.fn().mockRejectedValue(new Error('The disk is full.')),
      });
      connectors.showEditForm('sentry');
      await connectors.remove('last');
      const docs = generateMcpServer({ name: 'docs' });
      listMcpServers.mockResolvedValue([...SERVERS, docs]);

      const end = await connectors.add(DRAFT);

      expect({ end, form: connectors.addForm.value, servers: connectors.servers.value, lists: readLists(connectors) }).toEqual({
        end: 'added',
        form: { ...IDLE, status: text('settings.connectors.serverAdded', { name: 'docs' }) },
        servers: [...SERVERS, docs],
        lists: { outcome: null, outcomeCount: 1, editForm: null },
      });
      expect(addMcpServer).toHaveBeenCalledWith(DRAFT);
    });

    it('says why the main process refused a field, without reading the servers again, and counts each failure', async () => {
      const addMcpServer = vi.fn().mockResolvedValue(NAME_TAKEN);
      const { connectors, listMcpServers } = await setUp({ addMcpServer });

      const ends = [await connectors.add(DRAFT), await connectors.add(DRAFT)];

      expect({ ends, form: connectors.addForm.value, reads: listMcpServers.mock.calls.length }).toEqual({
        ends: ['refused', 'refused'],
        form: { failure: { kind: 'refused', problem: NAME_TAKEN }, failures: 2, isSaving: false, status: null },
        reads: 1,
      });
    });

    it('says why the add failed, and reads the servers and the recommended connectors again', async () => {
      const error = new Error('The disk is full.');
      const { connectors, listMcpServers, listRecommendedConnectors } = await setUp({ addMcpServer: vi.fn().mockRejectedValue(error) });

      const end = await connectors.add(DRAFT);

      expect({
        end,
        form: connectors.addForm.value,
        reads: [listMcpServers.mock.calls.length, listRecommendedConnectors.mock.calls.length],
      }).toEqual({
        end: 'failed',
        form: { failure: { kind: 'failed', error }, failures: 1, isSaving: false, status: null },
        reads: [2, 2],
      });
    });

    it('forgets why the last add failed and what it added as the next add starts, and ignores an add while one runs', async () => {
      const add = answerWhenTold<[McpServerDraft], McpServerDraftProblem | null>();
      const { connectors } = await setUp({ addMcpServer: add.call });
      const refused = connectors.add(DRAFT);
      add.answers[0]?.resolve(NAME_TAKEN);
      await refused;
      const added = connectors.add(DRAFT);
      add.answers[1]?.resolve(null);
      await added;

      const next = connectors.add({ name: 'docs-2', target: 'https://docs.example/mcp' });
      const saving = connectors.addForm.value;
      const ignored = await connectors.add(DRAFT);
      add.answers[2]?.resolve(null);
      await next;

      expect({ saving, ignored, calls: add.call.mock.calls.length, form: connectors.addForm.value }).toEqual({
        saving: { failure: null, failures: 1, isSaving: true, status: null },
        ignored: 'ignored',
        calls: 3,
        form: { failure: null, failures: 1, isSaving: false, status: text('settings.connectors.serverAdded', { name: 'docs-2' }) },
      });
    });
  });

  describe('the form that edits a server', () => {
    it('shows the form of a server, each with an id of its own, which forgets how the last change ended, and closes it', async () => {
      const { connectors } = await setUp({ deleteMcpServer: vi.fn().mockResolvedValue(true) });
      await connectors.remove('last');
      const before = readLists(connectors);

      connectors.showEditForm('sentry');
      const first = connectors.editForm.value;
      connectors.showEditForm('sentry');
      const second = connectors.editForm.value;
      connectors.closeEditForm();

      expect({ before: before.outcomeCount, first, second, after: readLists(connectors) }).toEqual({
        before: 1,
        first: { ...IDLE, id: 1, name: 'sentry' },
        second: { ...IDLE, id: 2, name: 'sentry' },
        after: { outcome: null, outcomeCount: 1, editForm: null },
      });
    });

    it('saves the server under its old name, closes the form and says so with the new trimmed name, once the servers are read again', async () => {
      const updateMcpServer = vi.fn().mockResolvedValue(null);
      const { connectors, listMcpServers } = await setUp({ updateMcpServer });
      const renamed = generateMcpServer({ name: 'sentry-prod' });
      listMcpServers.mockResolvedValue([renamed, LAST]);
      connectors.showEditForm('sentry');

      const end = await connectors.save({ name: ' sentry-prod ', target: 'https://sentry.acme.dev/mcp' });

      expect({ end, servers: connectors.servers.value, lists: readLists(connectors) }).toEqual({
        end: { kind: 'saved', name: 'sentry-prod' },
        servers: [renamed, LAST],
        lists: {
          outcome: { kind: 'done', message: text('settings.connectors.serverSaved', { name: 'sentry-prod' }) },
          outcomeCount: 1,
          editForm: null,
        },
      });
      expect(updateMcpServer).toHaveBeenCalledWith('sentry', { name: ' sentry-prod ', target: 'https://sentry.acme.dev/mcp' });
    });

    it.each([
      { name: 'refused a field', answer: () => Promise.resolve(NAME_TAKEN), failure: { kind: 'refused', problem: NAME_TAKEN }, reads: 1 },
      {
        name: 'failed',
        answer: () => Promise.reject(new Error('The disk is full.')),
        failure: { kind: 'failed', error: new Error('The disk is full.') },
        reads: 3,
      },
    ] as const)('keeps the form open and says why once the main process $name', async ({ answer, failure, reads }) => {
      const { connectors, listMcpServers } = await setUp({ updateMcpServer: vi.fn(answer) });
      connectors.showEditForm('sentry');

      const ends = [await connectors.save(DRAFT), await connectors.save(DRAFT)];

      expect({ ends: ends.map(({ kind }) => kind), lists: readLists(connectors), reads: listMcpServers.mock.calls.length }).toEqual({
        ends: [failure.kind, failure.kind],
        lists: { outcome: null, outcomeCount: 0, editForm: { id: 1, name: 'sentry', failure, failures: 2, isSaving: false } },
        reads,
      });
    });

    it('ignores a save while it runs, or with no form, and forgets why the last save failed as the next one starts', async () => {
      const update = answerWhenTold<[string, McpServerDraft], McpServerDraftProblem | null>();
      const { connectors } = await setUp({ updateMcpServer: update.call });
      const noForm = await connectors.save(DRAFT);
      connectors.showEditForm('sentry');
      const refused = connectors.save(DRAFT);
      update.answers[0]?.resolve(NAME_TAKEN);
      await refused;

      const next = connectors.save(DRAFT);
      const saving = connectors.editForm.value;
      const ignored = await connectors.save(DRAFT);
      update.answers[1]?.resolve(NAME_TAKEN);
      await next;

      expect({ noForm, saving, ignored, calls: update.call.mock.calls.length }).toEqual({
        noForm: { kind: 'ignored' },
        saving: { id: 1, name: 'sentry', failure: null, failures: 1, isSaving: true },
        ignored: { kind: 'ignored' },
        calls: 2,
      });
    });

    it.each([
      {
        name: 'once closed',
        leave: (connectors: Connectors) => {
          connectors.closeEditForm();
        },
        editForm: null,
      },
      {
        name: 'once another form shows',
        leave: (connectors: Connectors) => {
          connectors.showEditForm('last');
        },
        editForm: { ...IDLE, id: 2, name: 'last' },
      },
    ])('says why a save failed above the servers $name, and nothing of a refused field', async ({ leave, editForm }) => {
      const update = answerWhenTold<[string, McpServerDraft], McpServerDraftProblem | null>();
      const { connectors } = await setUp({ updateMcpServer: update.call });
      connectors.showEditForm('sentry');
      const refused = connectors.save(DRAFT);
      leave(connectors);
      update.answers[0]?.resolve(NAME_TAKEN);
      await refused;
      const afterRefused = readLists(connectors);
      connectors.showEditForm('sentry');
      const failed = connectors.save(DRAFT);
      leave(connectors);
      const error = new Error('The disk is full.');
      update.answers[1]?.reject(error);
      await failed;

      expect({ afterRefused, afterFailed: readLists(connectors) }).toEqual({
        afterRefused: { outcome: null, outcomeCount: 0, editForm },
        afterFailed: { outcome: { kind: 'failed', error }, outcomeCount: 1, editForm: editForm && { ...editForm, id: 4 } },
      });
    });

    it('closes any form once a save that ended after the user left its form works, as the old section did', async () => {
      const update = answerWhenTold<[string, McpServerDraft], McpServerDraftProblem | null>();
      const { connectors } = await setUp({ updateMcpServer: update.call });
      connectors.showEditForm('sentry');
      const saved = connectors.save(DRAFT);
      connectors.showEditForm('last');

      update.answers[0]?.resolve(null);
      const end = await saved;

      expect({ end, lists: readLists(connectors) }).toEqual({
        end: { kind: 'saved', name: 'docs' },
        lists: {
          outcome: { kind: 'done', message: text('settings.connectors.serverSaved', { name: 'docs' }) },
          outcomeCount: 1,
          editForm: null,
        },
      });
    });

    it.each([
      { name: 'once a read no longer holds its server', servers: [LAST] },
      { name: 'once a read says devaim can no longer edit its server', servers: [{ ...SENTRY, isEditable: false }, LAST] },
    ])('closes $name', async ({ servers }) => {
      const { connectors, listMcpServers } = await setUp();
      connectors.showEditForm('sentry');
      listMcpServers.mockResolvedValue(servers);

      await connectors.readAgain();

      expect(connectors.editForm.value).toBeNull();
    });

    it('stays open while a read keeps its server', async () => {
      const { connectors } = await setUp();
      connectors.showEditForm('sentry');

      await connectors.readAgain();

      expect(connectors.editForm.value).toEqual({ ...IDLE, id: 1, name: 'sentry' });
    });

    it('closes once a read fails, as the user approved, and the save that failed before it says why above the servers', async () => {
      const error = new Error('The disk is full.');
      const { connectors, listMcpServers } = await setUp({ updateMcpServer: vi.fn().mockRejectedValue(error) });
      connectors.showEditForm('sentry');
      listMcpServers.mockRejectedValueOnce(new Error('OpenCode did not answer.'));

      const end = await connectors.save(DRAFT);

      expect({ end, lists: readLists(connectors) }).toEqual({
        end: { kind: 'failed' },
        lists: { outcome: { kind: 'failed', error }, outcomeCount: 1, editForm: null },
      });
    });

    it('counts the failed reads of the servers and of the recommended connectors, even in the same words', async () => {
      const { connectors, listMcpServers, listRecommendedConnectors } = await setUp();
      listMcpServers.mockRejectedValue(new Error('OpenCode did not answer.'));
      listRecommendedConnectors.mockRejectedValue(new Error('Unknown.'));

      await connectors.readAgain();
      await connectors.readAgain();

      expect([connectors.serversReadFailures.value, connectors.recommendedReadFailures.value]).toEqual([2, 2]);
    });
  });

  describe('the deletion of a server', () => {
    it('deletes the server once the user confirms, and says so once the servers are read again, which closes its form', async () => {
      const deleteMcpServer = vi.fn().mockResolvedValue(true);
      const { connectors, listMcpServers } = await setUp({ deleteMcpServer });
      listMcpServers.mockResolvedValue([LAST]);
      connectors.showEditForm('sentry');

      const end = await connectors.remove('sentry');

      expect({ end, servers: connectors.servers.value, lists: readLists(connectors), isDeleting: connectors.isDeleting.value }).toEqual({
        end: 'deleted',
        servers: [LAST],
        lists: {
          outcome: { kind: 'done', message: text('settings.connectors.serverDeleted', { name: 'sentry' }) },
          outcomeCount: 1,
          editForm: null,
        },
        isDeleting: false,
      });
      expect(deleteMcpServer).toHaveBeenCalledWith('sentry');
    });

    it('keeps the form of another server open', async () => {
      const { connectors } = await setUp({ deleteMcpServer: vi.fn().mockResolvedValue(true) });
      connectors.showEditForm('sentry');

      await connectors.remove('last');

      expect(connectors.editForm.value).toEqual({ ...IDLE, id: 1, name: 'sentry' });
    });

    it('keeps the server when the user does not confirm, and forgets how the last change ended', async () => {
      const deleteMcpServer = vi.fn().mockRejectedValueOnce(new Error('The disk is full.')).mockResolvedValue(false);
      const { connectors, listMcpServers } = await setUp({ deleteMcpServer });
      await connectors.remove('sentry');

      const end = await connectors.remove('sentry');

      expect({ end, lists: readLists(connectors), reads: listMcpServers.mock.calls.length }).toEqual({
        end: 'kept',
        lists: { outcome: null, outcomeCount: 1, editForm: null },
        reads: 2,
      });
    });

    it('says why the deletion failed, and reads the servers again', async () => {
      const error = new Error('The disk is full.');
      const { connectors, listMcpServers } = await setUp({ deleteMcpServer: vi.fn().mockRejectedValue(error) });

      const ends = [await connectors.remove('sentry'), await connectors.remove('sentry')];

      expect({ ends, lists: readLists(connectors), reads: listMcpServers.mock.calls.length }).toEqual({
        ends: ['failed', 'failed'],
        lists: { outcome: { kind: 'failed', error }, outcomeCount: 2, editForm: null },
        reads: 3,
      });
    });

    it('is busy from the click on, forgets how the last change ended, and ignores another deletion meanwhile', async () => {
      const remove = answerWhenTold<[string], boolean>();
      const { connectors } = await setUp({ deleteMcpServer: remove.call, updateMcpServer: vi.fn().mockResolvedValue(null) });
      connectors.showEditForm('sentry');
      await connectors.save(DRAFT);

      const deleting = connectors.remove('sentry');
      const busy = { isDeleting: connectors.isDeleting.value, outcome: connectors.outcome.value };
      const ignored = await connectors.remove('last');
      remove.answers[0]?.resolve(false);
      await deleting;

      expect({ busy, ignored, calls: remove.call.mock.calls, isDeleting: connectors.isDeleting.value }).toEqual({
        busy: { isDeleting: true, outcome: null },
        ignored: 'ignored',
        calls: [['sentry']],
        isDeleting: false,
      });
    });
  });

  describe('the add of a recommended connector', () => {
    it('adds it, the others waiting from the click on, and writes the recommended connectors it answers', async () => {
      const add = answerWhenTold<[string], RecommendedConnectorSummary[]>();
      const { connectors, listMcpServers, listRecommendedConnectors } = await setUp({ addRecommendedConnector: add.call });

      const adding = connectors.addRecommended('chrome-devtools');
      const busy = connectors.addingRecommendedId.value;
      await connectors.addRecommended('playwright');
      add.answers[0]?.resolve(generateRecommendedConnectors({ isChromeAdded: true }));
      await adding;

      expect({
        busy,
        calls: add.call.mock.calls,
        adding: connectors.addingRecommendedId.value,
        recommended: connectors.recommended.value,
        reads: [listMcpServers.mock.calls.length, listRecommendedConnectors.mock.calls.length],
      }).toEqual({
        busy: 'chrome-devtools',
        calls: [['chrome-devtools']],
        adding: null,
        recommended: generateRecommendedConnectors({ isChromeAdded: true }),
        reads: [2, 1],
      });
    });

    it('says why an add failed until the recommended connectors are read again, and counts each failure', async () => {
      const error = new Error('The OpenCode config is read-only.');
      const { connectors, listRecommendedConnectors } = await setUp({ addRecommendedConnector: vi.fn().mockRejectedValue(error) });
      await connectors.addRecommended('chrome-devtools');
      await connectors.addRecommended('chrome-devtools');
      const failed = {
        failure: connectors.recommendedFailure.value,
        failures: connectors.recommendedFailures.value,
        reads: listRecommendedConnectors.mock.calls.length,
      };
      listRecommendedConnectors.mockRejectedValueOnce(new Error('Unknown.'));

      await connectors.readAgain();
      const afterFailedRead = connectors.recommendedFailure.value;
      await connectors.addRecommended('chrome-devtools');
      await connectors.readAgain();

      expect({ failed, afterFailedRead, afterRead: connectors.recommendedFailure.value }).toEqual({
        failed: { failure: error, failures: 2, reads: 3 },
        afterFailedRead: null,
        afterRead: null,
      });
    });

    it('keeps why an add failed while the servers are read or the recommended connectors written, and forgets it as the next add starts', async () => {
      const add = answerWhenTold<[string], RecommendedConnectorSummary[]>();
      const { app, devaim, connectors, listMcpServers } = await setUp({ addRecommendedConnector: add.call });
      const failing = connectors.addRecommended('chrome-devtools');
      const error = new Error('The OpenCode config is read-only.');
      add.answers[0]?.reject(error);
      await failing;
      listMcpServers.mockResolvedValue([LAST]);
      await app.data.queryClient.invalidateQueries({ queryKey: mcpServersQuery(devaim).queryKey });
      app.data.queryClient.setQueryData(recommendedConnectorsQuery(devaim).queryKey, RECOMMENDED);
      const kept = connectors.recommendedFailure.value;

      const next = connectors.addRecommended('chrome-devtools');

      expect({ kept, next: connectors.recommendedFailure.value }).toEqual({ kept: error, next: null });
      add.answers[1]?.resolve(RECOMMENDED);
      await next;
    });
  });
});
