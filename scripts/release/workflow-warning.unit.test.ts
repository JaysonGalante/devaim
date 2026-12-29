import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatSummaryWarning, formatWorkflowWarning } from './workflow-warning.ts';

describe('formatWorkflowWarning', () => {
  it('escapes what GitHub Actions reads as the end of a command', () => {
    const warning = formatWorkflowWarning('Board not updated', '100% refused\r\nby GitHub\r\n50% done');

    assert.equal(warning, '::warning title=Board not updated::100%25 refused%0D%0Aby GitHub%0D%0A50%25 done');
  });
});

describe('formatSummaryWarning', () => {
  it('keeps every line inside the warning', () => {
    const warning = formatSummaryWarning('Two tests:\n- one\n- two');

    assert.equal(warning, '> [!WARNING]\n> Two tests:\n> - one\n> - two\n');
  });
});
