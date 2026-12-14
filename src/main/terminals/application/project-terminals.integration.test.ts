import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { stopProjectTerminals } from './project-terminals.ts';

const TERMINALS_END_MS = 800;

describe('stopProjectTerminals', () => {
  it('waits for the terminals of the project to end, so that none outlives its worktree', async () => {
    let haveTerminalsEnded = false;
    const terminals = {
      async stopWithPrefix() {
        await setTimeout(TERMINALS_END_MS);
        haveTerminalsEnded = true;
      },
    };

    await stopProjectTerminals({ terminals }, 'project-1');

    assert.equal(haveTerminalsEnded, true);
  });
});
