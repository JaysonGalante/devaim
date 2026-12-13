import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildAgentInstructionLines } from './agent-instructions.ts';

describe('buildAgentInstructionLines', () => {
  it('adds nothing when no language is chosen and the memories are not shared', () => {
    const lines = buildAgentInstructionLines({ agentLanguage: '', memoryIndexPath: null });

    assert.deepEqual(lines, []);
  });

  it('asks for the chosen language and points to the shared memory index', () => {
    const lines = buildAgentInstructionLines({ agentLanguage: 'French', memoryIndexPath: '/home/me/MEMORY.md' });

    assert.match(lines[0] ?? '', /in French/);
    assert.match(lines[1] ?? '', /\/home\/me\/MEMORY\.md/);
  });
});
