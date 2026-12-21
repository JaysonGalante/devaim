import { describe, expect, it } from 'vitest';
import { text } from '#shared/i18n/text.ts';
import { generateMcpServer } from '#test-support/generators/connectors.ts';
import { chooseFocusAfterDeletion, describeServerCard, isEditableServer, toMcpServerDraft } from './connectors.ts';

describe('describeServerCard', () => {
  it('shows a remote server that is on, with Log in, Edit and Delete, and no source', () => {
    expect(describeServerCard(generateMcpServer())).toEqual({
      kind: text('settings.connectors.remote'),
      state: { label: text('settings.connectors.on'), tone: 'success' },
      hasLogIn: true,
      isEditable: true,
      source: null,
    });
  });

  it('shows a local server that is off, which no one signs in to', () => {
    expect(describeServerCard(generateMcpServer({ type: 'local', isEnabled: false, canAuthenticate: false }))).toEqual({
      kind: text('settings.connectors.local'),
      state: { label: text('settings.connectors.off'), tone: 'neutral' },
      hasLogIn: false,
      isEditable: true,
      source: null,
    });
  });

  it.each([
    {
      name: 'a server of the Claude Code config',
      server: { origin: 'Claude Code', isEditable: false, sourcePath: null },
      source: text('settings.connectors.claudeCodeServer'),
    },
    {
      name: 'a server of the Claude Code config, even with a file',
      server: { origin: 'Claude Code', isEditable: false, sourcePath: '/home/demo/.claude.json' },
      source: text('settings.connectors.claudeCodeServer'),
    },
    {
      name: 'a server of another OpenCode config',
      server: { isEditable: false, sourcePath: '/git/app/opencode.json' },
      source: text('settings.connectors.otherConfigServer', { path: '/git/app/opencode.json' }),
    },
    {
      name: 'a server of an OpenCode config devaim does not know',
      server: { isEditable: false, sourcePath: null },
      source: text('settings.connectors.otherConfigServerUnknown'),
    },
    {
      name: 'a server of an OpenCode config with an empty path',
      server: { isEditable: false, sourcePath: '' },
      source: text('settings.connectors.otherConfigServerUnknown'),
    },
    {
      name: 'a server of the global OpenCode config',
      server: { isEditable: true, sourcePath: '/home/demo/.config/opencode/opencode.json' },
      source: null,
    },
  ] as const)('says where to change $name', ({ server, source }) => {
    expect(describeServerCard(generateMcpServer(server)).source).toEqual(source);
  });
});

describe('toMcpServerDraft', () => {
  it('fills the form with the name, and the URL or the command as the config writes it', () => {
    expect(toMcpServerDraft(generateMcpServer({ name: 'last', target: 'npx last-mcp', editTarget: 'npx -y last-mcp' }))).toEqual({
      name: 'last',
      target: 'npx -y last-mcp',
    });
  });

  it('leaves the URL or the command empty when the config has none devaim can write back', () => {
    expect(toMcpServerDraft(generateMcpServer({ name: 'odd', editTarget: null })).target).toBe('');
  });
});

describe('isEditableServer', () => {
  it.each([
    { name: 'sentry', isEditable: true },
    { name: 'claude-tool', isEditable: false },
    { name: 'gone', isEditable: false },
  ])('tells whether devaim can still edit $name', ({ name, isEditable }) => {
    const servers = [generateMcpServer({ name: 'sentry' }), generateMcpServer({ name: 'claude-tool', isEditable: false })];

    expect(isEditableServer(servers, name)).toBe(isEditable);
  });
});

describe('chooseFocusAfterDeletion', () => {
  const remote = generateMcpServer({ name: 'remote' });
  const local = generateMcpServer({ name: 'local', canAuthenticate: false });
  const fixed = generateMcpServer({ name: 'fixed', canAuthenticate: false, isEditable: false });

  it.each([
    { name: 'Log in of the server in its place', servers: [local, remote, fixed], index: 1, focus: { name: 'remote', button: 'logIn' } },
    { name: 'Edit of a server no one signs in to', servers: [remote, local], index: 1, focus: { name: 'local', button: 'edit' } },
    {
      name: 'the first button of the last server when it was the last',
      servers: [local, remote],
      index: 2,
      focus: { name: 'remote', button: 'logIn' },
    },
    { name: 'the first server when its place is unknown', servers: [local, remote], index: -1, focus: { name: 'local', button: 'edit' } },
    { name: 'the list when the server in its place has no button', servers: [remote, fixed], index: 1, focus: null },
    { name: 'the list once it is empty', servers: [], index: 0, focus: null },
  ])('gives the focus to $name', ({ servers, index, focus }) => {
    expect(chooseFocusAfterDeletion(servers, index)).toEqual(focus);
  });
});
