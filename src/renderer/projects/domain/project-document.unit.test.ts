import { describe, expect, it } from 'vitest';
import { text } from '#shared/i18n/text.ts';
import { describeDocumentStatus, findAgentVersion, hasUnsavedText } from './project-document.ts';

describe('hasUnsavedText', () => {
  it.each([
    { markdown: '# Mine', base: '# Notes', expected: true, reason: 'the user changed it' },
    { markdown: '# Notes', base: '# Notes', expected: false, reason: 'the file holds it' },
    { markdown: '', base: null, expected: false, reason: 'an empty text needs no file' },
    { markdown: '# Mine', base: null, expected: true, reason: 'the file does not exist yet' },
    { markdown: '', base: '# Notes', expected: true, reason: 'the user emptied it' },
  ])('is $expected for "$markdown" over "$base": $reason', ({ markdown, base, expected }) => {
    expect(hasUnsavedText({ markdown, base })).toBe(expected);
  });
});

describe('findAgentVersion', () => {
  const unsaved = { markdown: '# Mine', base: '# Notes' };

  it.each([
    { inFile: '# Agent', held: unsaved, expected: '# Agent', reason: 'both wrote' },
    { inFile: '', held: unsaved, expected: '', reason: 'the agent emptied the file' },
    { inFile: '# Agent', held: { markdown: '# Mine', base: null }, expected: '# Agent', reason: 'the agent created the file meanwhile' },
    { inFile: '# Notes', held: unsaved, expected: null, reason: 'the agent wrote nothing' },
    { inFile: '# Mine', held: unsaved, expected: null, reason: 'both wrote the same' },
    { inFile: null, held: unsaved, expected: null, reason: 'the file is gone' },
    { inFile: undefined, held: unsaved, expected: null, reason: 'the file was not read' },
    { inFile: '# Agent', held: { markdown: '# Notes', base: '# Notes' }, expected: null, reason: 'the user has nothing to save' },
  ])('gives $expected when $reason', ({ inFile, held, expected }) => {
    expect(findAgentVersion(inFile, held)).toBe(expected);
  });
});

describe('describeDocumentStatus', () => {
  const saved = { isReady: true, readError: null, saveError: null, isUnsaved: false, news: 'saved' } as const;
  const [readError, saveError] = [new Error('EACCES'), new Error('ENOSPC')];
  const because = (message: string) => ({ error: text('errors.unexpected', { message }) });

  it.each([
    { state: saved, expected: text('shared.markdown.saved') },
    { state: { ...saved, news: 'updated-by-agent' }, expected: text('shared.markdown.updatedByAgent') },
    { state: { ...saved, news: 'agent-version-loaded' }, expected: text('shared.markdown.agentVersionLoaded') },
    { state: { ...saved, isReady: false }, expected: text('shared.markdown.loading') },
    { state: { ...saved, isReady: false, isUnsaved: true }, expected: text('shared.markdown.loading') },
    { state: { ...saved, isReady: false, readError }, expected: text('shared.markdown.openFailed', because('EACCES')) },
    { state: { ...saved, readError }, expected: text('shared.markdown.openFailed', because('EACCES')) },
    { state: { ...saved, isUnsaved: true }, expected: text('shared.markdown.unsaved') },
    { state: { ...saved, isUnsaved: true, readError }, expected: text('shared.markdown.unsaved') },
    { state: { ...saved, isUnsaved: true, readError, saveError }, expected: text('shared.markdown.saveFailed', because('ENOSPC')) },
  ] as const)('says $expected.key for $state', ({ state, expected }) => {
    expect(describeDocumentStatus(state)).toEqual(expected);
  });
});
