import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { text } from '#shared/i18n/text.ts';
import { createScriptedConfirmation } from '#test-support/fakes.ts';
import { itParam } from '#test-support/it-param.ts';
import { createDeadPageHandler } from './dead-page.ts';

let printed: unknown[][];

beforeEach(() => {
  printed = [];
  mock.method(console, 'error', (...parts: unknown[]) => printed.push(parts));
});

afterEach(() => {
  mock.restoreAll();
});

describe('the end of the page', () => {
  itParam(
    'is in the log with its reason, then the user reloads the window or quits devaim: quits ${value.isQuitting}',
    [
      { isQuitting: false, expected: ['reload'] },
      { isQuitting: true, expected: ['quit'] },
    ],
    async ({ isQuitting, expected }) => {
      const confirmation = createScriptedConfirmation([isQuitting]);
      const done: string[] = [];
      const onDeadPage = createDeadPageHandler({ confirmation, reload: () => done.push('reload'), quit: () => done.push('quit') });

      await onDeadPage({ reason: 'oom', exitCode: 5 });

      assert.deepEqual(
        { printed, requests: confirmation.requests, done },
        {
          printed: [['The page of the window ended: oom, with the code 5.']],
          requests: [
            {
              message: text('diagnostics.deadPage.title'),
              details: [text('diagnostics.deadPage.hint')],
              confirmLabel: text('diagnostics.deadPage.quit'),
              cancelLabel: text('diagnostics.deadPage.reload'),
            },
          ],
          done: expected,
        },
      );
    },
  );

  it('is asked about each time, as the window shows nothing until then', async () => {
    const confirmation = createScriptedConfirmation([false, false]);
    const reload = mock.fn();
    const onDeadPage = createDeadPageHandler({ confirmation, reload, quit: () => {} });

    await onDeadPage({ reason: 'crashed', exitCode: 11 });
    await onDeadPage({ reason: 'crashed', exitCode: 11 });

    assert.deepEqual([confirmation.requests.length, reload.mock.callCount()], [2, 2]);
  });
});
