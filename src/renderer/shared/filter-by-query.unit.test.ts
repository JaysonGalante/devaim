import { describe, expect, it } from 'vitest';
import { createGateways, createQueryClient } from '#renderer/main.ts';
import { text } from '#shared/i18n/text.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { filterByQuery } from './filter-by-query.ts';
import { connectWindowData } from './window-data.ts';

// The old window renders its texts in its language, which it reads from the window data: here, a window in French.
const devaim = createFakeDevaim();
devaim.appLanguage = 'fr';
connectWindowData({ queryClient: createQueryClient(), ...createGateways(devaim) });

const SESSIONS = [{ title: text('settings.history.untitledSession') }, { title: 'Scheduled: Monday release' }];

describe('filterByQuery', () => {
  it.each([
    { label: 'the words of a text, in the language of the window', query: 'SANS TITRE', shown: 1 },
    { label: 'a plain string', query: 'monday', shown: 1 },
    { label: 'nothing of the key of a text', query: 'untitledSession', shown: 0 },
  ])('matches the query against $label', ({ query, shown }) => {
    expect(filterByQuery(SESSIONS, query, (session) => session.title)).toHaveLength(shown);
  });
});
