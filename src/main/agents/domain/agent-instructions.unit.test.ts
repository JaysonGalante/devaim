import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildAgentInstructionLines } from './agent-instructions.ts';

describe('buildAgentInstructionLines', () => {
  it('includes the investigation completion and branch tracking instructions when no language is chosen and memories are not shared', () => {
    const lines = buildAgentInstructionLines({ agentLanguage: '', memoryIndexPath: null });

    assert.equal(lines.length, 2);
    assert.match(lines[0] ?? '', /\.devaim\/investigation-status\.json/);
    assert.match(lines[1] ?? '', /\.devaim\/branches\.json/);
  });

  it('asks for the chosen language and points to the shared memory index', () => {
    const lines = buildAgentInstructionLines({ agentLanguage: 'French', memoryIndexPath: '/home/me/MEMORY.md' });

    assert.match(lines[2] ?? '', /in French/);
    assert.match(lines[3] ?? '', /\/home\/me\/MEMORY\.md/);
  });
});
