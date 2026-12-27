import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { ConfirmationRequest } from '#main/shared/infrastructure/confirmation-dialog.ts';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { createScriptedConfirmation } from '#test-support/fakes.ts';
import { itParam } from '#test-support/it-param.ts';
import { createUncaughtErrorHandler } from './uncaught-error.ts';

let printed: unknown[][];

beforeEach(() => {
  printed = [];
  mock.method(console, 'error', (...parts: unknown[]) => printed.push(parts));
});

afterEach(() => {
  mock.restoreAll();
});

describe('an error that nothing caught', () => {
  itParam(
    'is in the log, then devaim restarts only when the user asks for it: ${value.isRestarting}',
    [{ isRestarting: true }, { isRestarting: false }],
    async ({ isRestarting }) => {
      const confirmation = createScriptedConfirmation([isRestarting]);
      const restart = mock.fn();
      const error = new Error('No scheduled task with id 3.');

      await createUncaughtErrorHandler({ confirmation, restart })(error);

      assert.deepEqual(
        { printed, requests: confirmation.requests, restarts: restart.mock.callCount() },
        {
          printed: [['Nothing caught this error:', error]],
          requests: [
            {
              message: text('diagnostics.uncaughtError.title'),
              details: [text('errors.unexpected', { message: 'No scheduled task with id 3.' }), text('diagnostics.uncaughtError.hint')],
              confirmLabel: text('diagnostics.uncaughtError.restart'),
              cancelLabel: text('diagnostics.uncaughtError.keepWorking'),
            },
          ],
          restarts: isRestarting ? 1 : 0,
        },
      );
    },
  );

  it('is in the log before devaim asks', async () => {
    let printedWhenAsked = 0;
    const confirmation = {
      confirm: async (_request: ConfirmationRequest) => {
        printedWhenAsked = printed.length;
        return false;
      },
    };

    await createUncaughtErrorHandler({ confirmation, restart: () => {} })(new UserFacingError('errors.trello.notConfigured'));

    assert.equal(printedWhenAsked, 1);
  });

  it('is asked about once: the next ones are only in the log, while the dialog is open and after it', async () => {
    const answer = Promise.withResolvers<boolean>();
    const requests: ConfirmationRequest[] = [];
    const confirmation = {
      confirm: (request: ConfirmationRequest) => {
        requests.push(request);
        return answer.promise;
      },
    };
    const restart = mock.fn();
    const onError = createUncaughtErrorHandler({ confirmation, restart });

    const first = onError(new Error('first'));
    const second = onError(new Error('second'));
    answer.resolve(false);
    await Promise.all([first, second]);
    await onError(new Error('third'));

    assert.deepEqual(
      { messages: printed.map(([, error]) => (error as Error).message), asked: requests.length, restarts: restart.mock.callCount() },
      { messages: ['first', 'second', 'third'], asked: 1, restarts: 0 },
    );
  });
});
