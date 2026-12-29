import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { MessageDraft } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { generateConversation, generateMessageDraft, generateUserMessage } from '#test-support/generators/conversation.ts';
import { itParam } from '#test-support/it-param.ts';
import { buildOutgoingMessage } from './agent-message.ts';

const CHOICES = {
  agents: [],
  commands: [
    { kind: 'command', name: 'greet', description: '' },
    { kind: 'skill', name: 'count', description: '' },
  ],
} as const;
const STARTED = generateConversation({ entries: [generateUserMessage()], choices: { agents: [], commands: [...CHOICES.commands] } });
const UNSTARTED = generateConversation({ choices: STARTED.choices });
const PROJECT_FILE = { kind: 'project-file', path: 'src/count.ts' } as const;

describe('buildOutgoingMessage', () => {
  itParam(
    'gives "${value.text}" as ${value.title}',
    [
      { title: 'it is', text: 'Fix the count.', message: { text: 'Fix the count.' } },
      { title: 'a skill with the whole text', text: '/count the totals', message: { text: '/count the totals', skillId: 'count' } },
      { title: 'it is, as nothing has this name', text: '/etc/hosts is wrong', message: { text: '/etc/hosts is wrong' } },
      { title: 'it is, as the name is not at the start', text: 'Run /greet', message: { text: 'Run /greet' } },
    ],
    ({ text, message }) => {
      const outgoing = buildOutgoingMessage(generateMessageDraft({ text }), STARTED);

      assert.deepEqual(outgoing, { kind: 'message', message });
    },
  );

  itParam(
    'runs the command of "${value.text}"',
    [
      { text: '/greet', words: '' },
      { text: '/greet Eve\nand Bob', words: 'Eve\nand Bob' },
    ],
    ({ text, words }) => {
      const outgoing = buildOutgoingMessage({ text, files: [PROJECT_FILE] }, STARTED);

      assert.deepEqual(outgoing, { kind: 'command', command: { name: 'greet', words, files: [PROJECT_FILE] } });
    },
  );

  it('tells the agent where the brief is with the first message, and keeps what the user wrote', () => {
    const outgoing = buildOutgoingMessage(generateMessageDraft({ text: '/count the totals' }), UNSTARTED);

    assert.ok(outgoing.kind === 'message');
    const { text, ...rest } = outgoing.message;
    assert.match(text, /^Read \.devaim\/brief\.md first[\s\S]*"Shall we start\?"[\s\S]*\n\n\/count the totals$/);
    assert.deepEqual(rest, { writtenText: '/count the totals', skillId: 'count' });
  });

  it('takes files alone as the first message', () => {
    const outgoing = buildOutgoingMessage({ text: '', files: [PROJECT_FILE] }, UNSTARTED);

    assert.ok(outgoing.kind === 'message');
    assert.match(outgoing.message.text, /\n\nSee the files that come with this message\.$/);
    assert.deepEqual(
      { writtenText: outgoing.message.writtenText, files: outgoing.message.files },
      { writtenText: '', files: [PROJECT_FILE] },
    );
  });

  it('takes a message sent just after the brief as the next one, which OpenCode has not told of yet', () => {
    const outgoing = buildOutgoingMessage(generateMessageDraft({ text: 'Only count.' }), { ...UNSTARTED, isWorking: true });

    assert.deepEqual(outgoing, { kind: 'message', message: { text: 'Only count.' } });
  });

  it('runs a command as it is even when it comes first, as it writes its own text', () => {
    const outgoing = buildOutgoingMessage(generateMessageDraft({ text: '/greet Eve' }), UNSTARTED);

    assert.deepEqual(outgoing, { kind: 'command', command: { name: 'greet', words: 'Eve' } });
  });

  itParam(
    'tells from its content that a file is ${value.mimeType}, whatever its name says',
    [
      { mimeType: 'image/png', content: Buffer.from('\x89PNG\r\n\x1a\n', 'latin1') },
      { mimeType: 'image/jpeg', content: Buffer.from('\xff\xd8\xff\xe0', 'latin1') },
      { mimeType: 'image/gif', content: Buffer.from('GIF89a') },
      { mimeType: 'image/webp', content: Buffer.from('RIFF\x10\x00\x00\x00WEBPVP8 ', 'latin1') },
      { mimeType: 'application/pdf', content: Buffer.from('%PDF-1.7') },
      { mimeType: 'video/mp4', content: Buffer.from('\0\0\0\x18ftypisom', 'latin1') },
      { mimeType: 'video/quicktime', content: Buffer.from('\0\0\0\x14ftypqt  ', 'latin1') },
      { mimeType: 'video/webm', content: Buffer.from('\x1a\x45\xdf\xa3\x9f\x42\x82\x84webm', 'latin1') },
      { mimeType: 'audio/mp4', content: Buffer.from('\0\0\0\x18ftypM4A ', 'latin1') },
      { mimeType: 'audio/wav', content: Buffer.from('RIFF\x10\x00\x00\x00WAVE\xff', 'latin1') },
      { mimeType: 'audio/ogg', content: Buffer.from('OggS\0\x02', 'latin1') },
      { mimeType: 'audio/flac', content: Buffer.from('fLaC\0\0', 'latin1') },
      { mimeType: 'audio/mpeg', content: Buffer.from('ID3\x04\0\0', 'latin1') },
      { mimeType: 'audio/mpeg', content: Buffer.from('\xff\xfb\x90\x00', 'latin1') },
      { mimeType: 'audio/aac', content: Buffer.from('\xff\xf1\x50\x80', 'latin1') },
      { mimeType: 'audio/mp4', content: Buffer.from('\0\0\0\x18ftypM4B ', 'latin1') },
      ...['ID3 tags hold a title.', 'The ftypisom box starts a video.', 'OggS starts a page.', 'fLaC'].map((words) => ({
        mimeType: 'text/plain',
        content: Buffer.from(words),
      })),
      { mimeType: 'text/plain', content: Buffer.from('{"total": "été"}') },
      { mimeType: 'text/plain', content: Buffer.from('') },
    ],
    ({ mimeType, content }) => {
      const draft = buildUpload(content);

      const outgoing = buildOutgoingMessage(draft, STARTED);

      assert.deepEqual(outgoing, {
        kind: 'message',
        message: { text: draft.text, files: [{ kind: 'upload', name: 'file.dat', mimeType, content: content.toString('base64') }] },
      });
    },
  );

  itParam(
    'refuses ${value.title}, and names it',
    [
      { title: 'a file that no model reads', content: Buffer.from([0, 1, 2, 255]) },
      { title: 'a text in Latin-1', content: Buffer.from('\xe9t\xe9 2026', 'latin1') },
      { title: 'a text with an end in the middle', content: Buffer.from('a\0b') },
      ...['heic', 'mif1', 'avif', 'crx '].map((brand) => ({
        title: `a picture of the brand ${brand}, which starts as a video can`,
        content: Buffer.from(`\0\0\0\x18ftyp${brand}`, 'latin1'),
      })),
      { title: 'a text in UTF-16, which starts as a sound can', content: Buffer.from('\ufeffhi', 'utf16le') },
      { title: 'a video in AVI, which starts as a picture can', content: Buffer.from('RIFF\x10\x00\x00\x00AVI \xff', 'latin1') },
      {
        title: 'a video in Matroska, which starts as one in WebM',
        content: Buffer.from('\x1a\x45\xdf\xa3\x9f\x42\x82\x88matroska', 'latin1'),
      },
    ],
    ({ content }) => {
      const act = () => buildOutgoingMessage(buildUpload(content), STARTED);

      assert.throws(act, new UserFacingError('errors.agents.fileUnsupported', { file: 'file.dat' }));
    },
  );
});

function buildUpload(content: Buffer): MessageDraft {
  return { text: 'See this.', files: [{ kind: 'upload', name: 'file.dat', content: content.toString('base64') }] };
}
