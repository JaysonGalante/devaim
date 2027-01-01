import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { QuickPromptSummary } from '#shared/contract';
import { generateAgentStep, generateAgentText, generateAgentThought, generateUserMessage } from '#test-support/generators/conversation.ts';
import { generateQuickPrompt } from '#test-support/generators/quick-prompt.ts';
import { buildPromptHandoff, projectHandoff } from './prompt-handoff.ts';

it('refreshes the preview after a settings change without delivering the same transcript twice', () => {
  const prompt = generateQuickPrompt();
  const entries = [generateUserMessage({ text: 'Where is the count?' })];
  const preview = buildPromptHandoff(prompt, entries, 'repo', 'folder');
  const settings = { ...prompt.settings, isAutoMode: !prompt.settings.isAutoMode };

  const changed = buildPromptHandoff({ ...prompt, settings }, entries, 'repo', 'folder');
  const next = buildPromptHandoff(prompt, [...entries, generateUserMessage()], 'repo', 'folder');
  const delivery = projectHandoff(prompt.id, preview);

  assert.notEqual(changed.id, preview.id);
  assert.deepEqual(projectHandoff(prompt.id, changed), delivery);
  assert.notEqual(projectHandoff(prompt.id, next).id, delivery.id);
  assert.notEqual(projectHandoff('another-prompt', preview).id, delivery.id);
});

it('previews the visible questions and answers, without private thoughts or prompt-only links', () => {
  const prompt: QuickPromptSummary = {
    id: 'prompt-1',
    title: 'The count',
    originProjectId: null,
    context: { kind: 'project', projectId: 'target', label: 'Reports' },
    settings: { model: null, variant: null, isAutoMode: false },
    updatedAt: '2026-12-27T10:00:00.000Z',
  };
  const entries = [
    generateUserMessage({ text: 'Where is the count?' }),
    generateAgentStep({
      parts: [
        generateAgentThought(),
        generateAgentText({ text: 'See [report.ts:5](https://quick-prompt.invalid/87f1a191-70dc-4cc7-8461-7f6d2fb96378#L5).' }),
      ],
    }),
  ];

  const handoff = buildPromptHandoff(prompt, entries, 'repo', 'folder');
  const same = buildPromptHandoff(prompt, entries, 'repo', 'folder');
  const different = buildPromptHandoff({ ...prompt, context: { kind: 'none' } }, entries, null, null);

  assert.equal(handoff.transcript, 'User: Where is the count?\n\nAgent: See report.ts:5.');
  assert.equal(handoff.projectId, 'target');
  assert.deepEqual(same, handoff);
  assert.notEqual(different.id, handoff.id);
});

it('keeps the labels of bracketed file citations and leaves ordinary links and code alone', () => {
  const prompt = generateQuickPrompt();
  const address = 'https://quick-prompt.invalid/87f1a191-70dc-4cc7-8461-7f6d2fb96378#L12';
  const path = 'src/app/[id]/page.tsx:12';
  const citation = `[${path}](${address})`;
  const example = `See [the docs](https://example.org/routes). Example: \`${citation}\`.`;
  const block = `\`\`\`md\n${citation}\n\`\`\``;
  const answer = [
    example,
    `- **${citation}** and ${citation}\n- [src/app/[[...slug]]/page.tsx:12][route]`,
    block,
    citation,
    `[route]: ${address}`,
  ].join('\n\n');
  const entries = [generateAgentStep({ parts: [generateAgentText({ text: answer })] })];

  const { transcript } = buildPromptHandoff(prompt, entries, null, null);

  assert.equal(transcript, `Agent: ${example}\n\n- **${path}** and ${path}\n- src/app/[[...slug]]/page.tsx:12\n\n${block}\n\n${path}\n\n`);
});

it('preserves code in repeated labels, escaped brackets and external references', () => {
  const prompt = generateQuickPrompt();
  const address = 'https://quick-prompt.invalid/87f1a191-70dc-4cc7-8461-7f6d2fb96378#L5';
  const label = '`[id].ts:5`';
  const citation = `[${label}](${address})`;
  const docs = '[docs][guide]\n\n[guide]: https://example.org';
  const answer = `${citation}, ${citation}, [\\[id\\].ts:5](${address}), ![file](${address}) and ${docs}`;
  const entries = [generateAgentStep({ parts: [generateAgentText({ text: answer })] })];

  const { transcript } = buildPromptHandoff(prompt, entries, null, null);

  assert.equal(transcript, `Agent: ${label}, ${label}, [id].ts:5, file and ${docs}`);
});
