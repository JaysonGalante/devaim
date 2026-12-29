import { describe, expect, it } from 'vitest';
import type { AgentStep } from '#shared/contract';
import {
  generateAgentStep,
  generateAgentText,
  generateAgentThought,
  generateFileEdit,
  generateToolCall,
  generateUserMessage,
} from '#test-support/generators/conversation.ts';
import { type TimelineItem, buildTimeline } from './timeline.ts';

describe('buildTimeline()', () => {
  it('puts the answers of the model in a row in one turn of the agent, up to the next message', () => {
    const [question, next] = [generateUserMessage(), generateUserMessage()];
    const [first, second, last] = [generateAnswer(), generateAnswer(), generateAnswer()];

    const items = buildTimeline([question, first, second, next, last]);

    expect(items.map(describeItem)).toEqual([question.text, `${readText(first)} | ${readText(second)}`, next.text, readText(last)]);
  });

  it('starts another turn when the user changes the model, the effort or the agent', () => {
    const step = generateAgentStep({ parts: [generateAgentText()] });
    const others = [{ model: 'openai/gpt-5' }, { variant: 'high' }, { agentName: 'plan' }].map((changes) =>
      generateAgentStep({ ...changes, parts: [generateAgentText()] }),
    );

    const lastItems = others.map((other) => buildTimeline([step, other])[1]);

    expect(lastItems.map((item) => item?.kind === 'agent-turn' && [item.agentName, item.model, item.variant])).toEqual([
      ['build', 'openai/gpt-5', null],
      ['build', step.model, 'high'],
      ['plan', step.model, null],
    ]);
  });

  it('folds the calls in a row to one block, even from one answer of the model to the next', () => {
    const [text, thought] = [generateAgentText(), generateAgentThought()];
    const calls = [generateToolCall(), generateToolCall(), generateToolCall()] as const;
    const lastCall = generateToolCall();
    const first = generateAgentStep({ parts: [text, calls[0], calls[1]] });
    const last = generateAgentStep({ parts: [thought, lastCall] });

    const [turn] = buildTimeline([first, generateAgentStep({ parts: [calls[2]] }), last]);

    expect(turn?.kind === 'agent-turn' && turn.blocks).toEqual([
      { ...text, id: `${first.id}:${text.id}` },
      { kind: 'tool-calls', id: `${first.id}:${calls[0].id}`, calls },
      { ...thought, id: `${last.id}:${thought.id}` },
      { kind: 'tool-calls', id: `${last.id}:${lastCall.id}`, calls: [lastCall] },
    ]);
  });

  it('takes the files that a call changed out of the calls that fold, each in a block of its own', () => {
    const edits = [generateFileEdit(), generateFileEdit()] as const;
    const calls = [generateToolCall(), generateToolCall({ toolName: 'patch', edits: [...edits] }), generateToolCall()] as const;
    const step = generateAgentStep({ parts: [...calls] });

    const [turn] = buildTimeline([step]);

    expect(turn?.kind === 'agent-turn' && turn.blocks).toEqual([
      { kind: 'tool-calls', id: `${step.id}:${calls[0].id}`, calls: [calls[0]] },
      { kind: 'edited-file', id: `${step.id}:${calls[1].id}:0`, edit: edits[0] },
      { kind: 'edited-file', id: `${step.id}:${calls[1].id}:1`, edit: edits[1] },
      { kind: 'tool-calls', id: `${step.id}:${calls[2].id}`, calls: [calls[2]] },
    ]);
  });

  it('takes a sub-agent out of the calls that fold, but for a call that has not started one', () => {
    const calls = [generateToolCall({ toolName: 'subagent', subAgentId: 'ses_2' }), generateToolCall({ toolName: 'subagent' })] as const;
    const step = generateAgentStep({ parts: [...calls] });

    const [turn] = buildTimeline([step]);

    expect(turn?.kind === 'agent-turn' && turn.blocks).toEqual([
      { kind: 'sub-agent', id: `${step.id}:${calls[0].id}`, subAgentId: 'ses_2', call: calls[0] },
      { kind: 'tool-calls', id: `${step.id}:${calls[1].id}`, calls: [calls[1]] },
    ]);
  });

  it('gives each block an id of its own, as two answers name their texts the same', () => {
    const steps = [1, 2].map(() => generateAgentStep({ parts: [generateAgentText({ id: 'text-0' })] }));

    const [turn] = buildTimeline(steps);

    const ids = turn?.kind === 'agent-turn' ? turn.blocks.map(({ id }) => id) : [];
    expect(new Set(ids).size).toBe(2);
  });

  it('leaves out the texts that hold nothing, and the turn of a model that has said nothing yet', () => {
    const steps = [
      generateAgentStep(),
      generateAgentStep({ parts: [generateAgentText({ text: ' \n' }), generateAgentThought({ text: '' })] }),
    ];

    const items = buildTimeline(steps);

    expect(items).toEqual([]);
  });

  it('says why an answer broke off, after what the model wrote of it', () => {
    const step = generateAgentStep({ parts: [generateAgentText()], failure: 'The connection was lost.' });

    const [turn] = buildTimeline([step]);

    expect(turn?.kind === 'agent-turn' && turn.blocks.at(-1)).toEqual({
      kind: 'broken-answer',
      id: `${step.id}:failure`,
      reason: 'The connection was lost.',
    });
  });

  it('keeps the end of a run and a summary at their place, and ends the turn there', () => {
    const entries = [
      generateAnswer(),
      { kind: 'stopped-run', id: 'run-1' } as const,
      { kind: 'summary', id: 'summary-1' } as const,
      { kind: 'failed-run', id: 'run-2', reason: 'Quota exceeded' } as const,
      generateAnswer(),
    ];

    const items = buildTimeline(entries);

    expect(items.map(({ kind }) => kind)).toEqual(['agent-turn', 'stopped-run', 'summary', 'failed-run', 'agent-turn']);
  });

  it('keeps the turns and the blocks that did not change, so that the window draws only the rest', () => {
    const [text, call] = [generateAgentText(), generateToolCall()];
    const first = generateAgentStep({ parts: [text, generateAgentThought(), call, generateToolCall()], failure: 'Overloaded' });
    const live = generateAgentStep({ parts: [generateAgentText({ id: 'text-0' }), generateToolCall()] });
    const entries = [generateUserMessage(), first, generateUserMessage(), live];
    const last = buildTimeline(entries);
    const written = { ...live, parts: [...live.parts, generateAgentText({ id: 'text-1' })] };

    const next = buildTimeline([...entries.slice(0, -1), written], last);

    const [lastTurn, nextTurn] = [last.at(-1), next.at(-1)];
    expect(next.map((item, index) => item === last[index])).toEqual([true, true, true, false]);
    expect(listBlocks(nextTurn).map((block, index) => block === listBlocks(lastTurn)[index])).toEqual([true, true, false]);
  });

  it('drops what goes, such as the start of an answer that begins again', () => {
    const step = generateAgentStep({ parts: [generateAgentText(), generateToolCall()] });
    const last = buildTimeline([step]);

    const [turn] = buildTimeline([{ ...step, parts: step.parts.slice(0, 1) }], last);

    expect(listBlocks(turn).map(({ kind }) => kind)).toEqual(['text']);
  });

  it.each([
    { what: 'the words of a text', before: generateAgentText({ id: 'a', text: 'The' }), after: { text: 'The count' } },
    {
      what: 'the end of a thought',
      before: generateAgentThought({ id: 'a', endedAt: null }),
      after: { endedAt: '2026-12-27T10:00:00.000Z' },
    },
    { what: 'the status of a call', before: generateToolCall({ id: 'a', status: 'running' }), after: { status: 'done' } },
  ])('gives $what as soon as it changes', ({ before, after }) => {
    const step = generateAgentStep({ parts: [before] });
    const last = buildTimeline([step]);
    const changed = { ...step, parts: [{ ...before, ...after } as typeof before] };

    expect(buildTimeline([changed], last)).toEqual(buildTimeline([changed]));
  });
});

function generateAnswer(): AgentStep {
  return generateAgentStep({ parts: [generateAgentText()] });
}

function describeItem(item: TimelineItem): string {
  if (item.kind === 'user-message') return item.text;
  if (item.kind !== 'agent-turn') return item.kind;
  return item.blocks.map((block) => (block.kind === 'text' ? block.text : block.kind)).join(' | ');
}

function readText({ parts }: AgentStep): string {
  return parts.map((part) => (part.kind === 'text' ? part.text : part.kind)).join(' | ');
}

function listBlocks(item: TimelineItem | undefined) {
  return item?.kind === 'agent-turn' ? item.blocks : [];
}
