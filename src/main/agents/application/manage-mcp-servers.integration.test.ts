import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createOpencodeConfigTarget } from '#main/migration/infrastructure/opencode-config-target.ts';
import type { ConfirmationRequest } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { Project } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { addMcpServer, deleteMcpServer, updateMcpServer } from './manage-mcp-servers.ts';

function setUpGlobalConfig(
  config: unknown,
  {
    initialProjects = [] as Project[],
    confirm = true,
  }: {
    initialProjects?: Project[];
    confirm?: boolean;
  } = {},
) {
  const configDirectory = createTemporaryDirectory();
  const configPath = path.join(configDirectory, 'opencode.json');
  fs.writeFileSync(configPath, JSON.stringify(config));
  const projects = [...initialProjects];
  const notifiedProjects: Project[] = [];
  const confirmations: ConfirmationRequest[] = [];
  return {
    configDirectory,
    configPath,
    confirmations,
    notifiedProjects,
    dependencies: {
      opencodeConfig: createOpencodeConfigTarget(configDirectory),
      system: { homedir: '/Users/demo' },
      confirmation: {
        confirm: async (request: ConfirmationRequest) => {
          confirmations.push(request);
          return confirm;
        },
      },
      projects: {
        fetchAll: () => projects,
        update(id: string, changes: Partial<Project>) {
          const index = projects.findIndex((candidate) => candidate.id === id);
          if (index < 0) throw new Error(`Unknown project ${id}`);
          projects[index] = { ...projects[index]!, ...changes };
          return projects[index]!;
        },
      },
      notify: (_event: 'projectUpdated', payload: Project) => {
        notifiedProjects.push(payload);
      },
    },
    readConfig: () => JSON.parse(fs.readFileSync(configPath, 'utf8')) as unknown,
    listProjects: () => projects,
  };
}

describe('addMcpServer', () => {
  it('adds the server to the global OpenCode config, in the shape that OpenCode 1 reads too', () => {
    const { dependencies, readConfig } = setUpGlobalConfig({ model: 'anthropic/claude-opus-5-5' });

    addMcpServer(dependencies, { name: 'everything', target: 'npx -y @modelcontextprotocol/server-everything' });

    assert.deepEqual(readConfig(), {
      model: 'anthropic/claude-opus-5-5',
      mcp: { everything: { type: 'local', command: ['npx', '-y', '@modelcontextprotocol/server-everything'] } },
    });
  });

  it('points to the name when the config already has it, and leaves the config as it was', () => {
    const config = { mcp: { servers: { sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' } } } };
    const { dependencies, readConfig } = setUpGlobalConfig(config);

    const problem = addMcpServer(dependencies, { name: 'sentry', target: 'https://sentry.acme.dev/mcp' });

    assert.deepEqual(
      { problem, config: readConfig() },
      {
        problem: { field: 'name', message: { key: 'errors.connectors.nameTaken', params: { name: 'sentry' } } },
        config,
      },
    );
  });

  it('points to the target when the draft cannot be read, and leaves the config as it was', () => {
    const { dependencies, readConfig } = setUpGlobalConfig({});

    const problem = addMcpServer(dependencies, { name: 'sentry', target: 'mcp.sentry.dev/mcp' });

    assert.deepEqual({ field: problem?.field, config: readConfig() }, { field: 'target', config: {} });
  });

  itParam(
    'names the file and the entry to add by hand when ${value.label}',
    [
      {
        label: 'the config has comments',
        breakConfig: (configPath: string) => fs.writeFileSync(configPath, '{\n  // mine\n}\n'),
        expectedKey: 'errors.connectors.commentedConfig',
        expectedError: undefined,
      },
      {
        label: 'devaim cannot read the config',
        breakConfig: (configPath: string) => fs.chmodSync(configPath, 0o000),
        expectedKey: 'errors.connectors.configNotEdited',
        expectedError: "EACCES: permission denied, open '{path}'",
      },
    ],
    ({ breakConfig, expectedKey, expectedError }) => {
      const { configPath, dependencies } = setUpGlobalConfig({});
      breakConfig(configPath);

      const act = () => addMcpServer(dependencies, { name: 'sentry', target: 'https://mcp.sentry.dev/mcp' });

      assert.throws(act, (error: UserFacingError) => {
        assert.deepEqual(error.text, {
          key: expectedKey,
          params: {
            path: configPath,
            entry: '"sentry": {"type":"remote","url":"https://mcp.sentry.dev/mcp"}',
            ...(expectedError ? { error: expectedError.replace('{path}', configPath) } : {}),
          },
        });
        return true;
      });
    },
  );
});

describe('updateMcpServer', () => {
  it('updates name and target while keeping hidden keys, other connectors, their order, and disabled project connectors', () => {
    const projectWithDisabled = generateProject({ id: 'p1', disabledConnectors: ['cli:gh', 'mcp:opencode:sentry'] });
    const otherProject = generateProject({ id: 'p2', disabledConnectors: ['mcp:claude:sentry'] });
    const { dependencies, readConfig, listProjects, notifiedProjects } = setUpGlobalConfig(
      {
        model: 'anthropic/claude-opus-5-5',
        mcp: {
          first: { type: 'remote', url: 'https://first.example/mcp' },
          sentry: {
            type: 'remote',
            url: 'https://mcp.sentry.dev/mcp',
            headers: { Authorization: 'Bearer tok' },
            enabled: false,
            custom: true,
          },
          last: { type: 'local', command: ['npx', 'last'] },
        },
      },
      { initialProjects: [projectWithDisabled, otherProject] },
    );

    const problem = updateMcpServer(dependencies, 'sentry', { name: 'sentry-prod', target: 'https://sentry.acme.dev/mcp' });

    assert.equal(problem, null);
    assert.deepEqual(readConfig(), {
      model: 'anthropic/claude-opus-5-5',
      mcp: {
        first: { type: 'remote', url: 'https://first.example/mcp' },
        'sentry-prod': {
          type: 'remote',
          url: 'https://sentry.acme.dev/mcp',
          headers: { Authorization: 'Bearer tok' },
          enabled: false,
          custom: true,
        },
        last: { type: 'local', command: ['npx', 'last'] },
      },
    });
    assert.deepEqual(
      listProjects().map((p) => ({ id: p.id, disabledConnectors: p.disabledConnectors })),
      [
        { id: 'p1', disabledConnectors: ['cli:gh', 'mcp:opencode:sentry-prod'] },
        { id: 'p2', disabledConnectors: ['mcp:claude:sentry'] },
      ],
    );
    assert.deepEqual(
      notifiedProjects.map((p) => p.id),
      ['p1'],
    );
  });

  it('refuses a name already used by another connector or an invalid target and leaves config unchanged', () => {
    const config = {
      mcp: {
        sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' },
        playwright: { type: 'local', command: ['npx', '@playwright/mcp'] },
      },
    };
    const { dependencies, readConfig } = setUpGlobalConfig(config);

    const takenProblem = updateMcpServer(dependencies, 'sentry', { name: 'playwright', target: 'https://mcp.sentry.dev/mcp' });
    const targetProblem = updateMcpServer(dependencies, 'sentry', { name: 'sentry', target: 'mcp.sentry.dev/mcp' });

    assert.deepEqual(
      { takenProblem, targetField: targetProblem?.field, config: readConfig() },
      {
        takenProblem: { field: 'name', message: { key: 'errors.connectors.nameTaken', params: { name: 'playwright' } } },
        targetField: 'target',
        config,
      },
    );
  });

  itParam(
    'names the file and replacement entry when ${value.label}',
    [
      {
        label: 'the config has comments',
        breakConfig: (configPath: string) => fs.writeFileSync(configPath, '{\n  // mine\n}\n'),
        expectedKey: 'errors.connectors.commentedConfigUpdate',
        expectErrorParam: false,
      },
      {
        label: 'devaim cannot read the config',
        breakConfig: (configPath: string) => fs.chmodSync(configPath, 0o000),
        expectedKey: 'errors.connectors.configNotUpdated',
        expectErrorParam: true,
      },
      {
        label: 'the config has no write access',
        breakConfig: (configPath: string) => fs.chmodSync(configPath, 0o444),
        expectedKey: 'errors.connectors.configNotUpdated',
        expectErrorParam: true,
      },
    ],
    ({ breakConfig, expectedKey, expectErrorParam }) => {
      const { configPath, dependencies } = setUpGlobalConfig({
        mcp: { sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' } },
      });
      breakConfig(configPath);
      try {
        const act = () => updateMcpServer(dependencies, 'sentry', { name: 'sentry-prod', target: 'https://sentry.acme.dev/mcp' });

        assert.throws(act, (error: UserFacingError) => {
          assert.equal(error.text.key, expectedKey);
          assert.equal(error.text.params?.path, configPath);
          assert.equal(error.text.params?.currentName, 'sentry');
          assert.equal(error.text.params?.entry, '"sentry-prod": {"type":"remote","url":"https://sentry.acme.dev/mcp"}');
          assert.equal(Boolean(error.text.params?.error), expectErrorParam);
          return true;
        });
      } finally {
        fs.chmodSync(configPath, 0o644);
      }
    },
  );
});

describe('deleteMcpServer', () => {
  it('asks for confirmation naming the connector, deletes it, and drops it from disabled project connectors', async () => {
    const projectWithDisabled = generateProject({ id: 'p1', disabledConnectors: ['cli:gh', 'mcp:opencode:sentry'] });
    const otherProject = generateProject({ id: 'p2', disabledConnectors: ['mcp:claude:sentry'] });
    const { dependencies, readConfig, listProjects, notifiedProjects, confirmations } = setUpGlobalConfig(
      {
        model: 'm',
        mcp: {
          first: { type: 'remote', url: 'https://first.example/mcp' },
          sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' },
          last: { type: 'local', command: ['npx', 'last'] },
        },
      },
      { initialProjects: [projectWithDisabled, otherProject], confirm: true },
    );

    const deleted = await deleteMcpServer(dependencies, 'sentry');

    assert.equal(deleted, true);
    assert.deepEqual(confirmations[0]?.message, { key: 'settings.connectors.deleteConfirm', params: { name: 'sentry' } });
    assert.deepEqual(readConfig(), {
      model: 'm',
      mcp: {
        first: { type: 'remote', url: 'https://first.example/mcp' },
        last: { type: 'local', command: ['npx', 'last'] },
      },
    });
    assert.deepEqual(
      listProjects().map((p) => ({ id: p.id, disabledConnectors: p.disabledConnectors })),
      [
        { id: 'p1', disabledConnectors: ['cli:gh'] },
        { id: 'p2', disabledConnectors: ['mcp:claude:sentry'] },
      ],
    );
    assert.deepEqual(
      notifiedProjects.map((p) => p.id),
      ['p1'],
    );
  });

  it('keeps the config and projects untouched when confirmation is cancelled', async () => {
    const config = { mcp: { sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' } } };
    const projectWithDisabled = generateProject({ id: 'p1', disabledConnectors: ['mcp:opencode:sentry'] });
    const { dependencies, readConfig, listProjects } = setUpGlobalConfig(config, {
      initialProjects: [projectWithDisabled],
      confirm: false,
    });

    const deleted = await deleteMcpServer(dependencies, 'sentry');

    assert.equal(deleted, false);
    assert.deepEqual(readConfig(), config);
    assert.deepEqual(listProjects()[0]?.disabledConnectors, ['mcp:opencode:sentry']);
  });

  itParam(
    'names the file and entry to remove when ${value.label}',
    [
      {
        label: 'the config has comments',
        breakConfig: (configPath: string) => fs.writeFileSync(configPath, '{\n  // mine\n}\n'),
        expectedKey: 'errors.connectors.commentedConfigDelete',
        expectErrorParam: false,
      },
      {
        label: 'the config has no write access',
        breakConfig: (configPath: string) => fs.chmodSync(configPath, 0o444),
        expectedKey: 'errors.connectors.configNotDeleted',
        expectErrorParam: true,
      },
    ],
    async ({ breakConfig, expectedKey, expectErrorParam }) => {
      const { configPath, dependencies } = setUpGlobalConfig({
        mcp: { sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' } },
      });
      breakConfig(configPath);
      try {
        await assert.rejects(
          () => deleteMcpServer(dependencies, 'sentry'),
          (error: UserFacingError) => {
            assert.equal(error.text.key, expectedKey);
            assert.equal(error.text.params?.path, configPath);
            assert.equal(error.text.params?.name, 'sentry');
            assert.equal(Boolean(error.text.params?.error), expectErrorParam);
            return true;
          },
        );
      } finally {
        fs.chmodSync(configPath, 0o644);
      }
    },
  );
});
