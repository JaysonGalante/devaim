import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildAgentInstructionLines } from './agent-instructions.ts';

describe('buildAgentInstructionLines', () => {
  it('only asks to mark a complete investigation as done when no language is chosen and the memories are not shared', () => {
    const lines = buildAgentInstructionLines({ agentLanguage: '', memoryIndexPath: null });

    assert.deepEqual(lines, [
      '- In a bug investigation, when the investigation is complete, set `status` to `done` in `.devaim/investigation-status.json`: devaim notifies me.',
    ]);
  });

  it('asks for the chosen language and points to the shared memory index', () => {
    const lines = buildAgentInstructionLines({ agentLanguage: 'French', memoryIndexPath: '/home/me/MEMORY.md' });

    assert.match(lines[1] ?? '', /in French/);
    assert.match(lines[2] ?? '', /\/home\/me\/MEMORY\.md/);
  });
});
