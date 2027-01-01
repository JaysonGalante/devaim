import { screen } from '@testing-library/vue';
import { expect, it, vi } from 'vitest';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateConversation, generatePermissionRequest } from '#test-support/generators/conversation.ts';
import { generateModelList } from '#test-support/generators/model-list.ts';
import { generateQuickPrompt } from '#test-support/generators/quick-prompt.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import QuickPromptView from './QuickPromptView.vue';

it('does not approve a different read with the second click of a double click', async () => {
  const prompt = generateQuickPrompt();
  const first = fileRead('src/invite.ts');
  const second = fileRead('README.md');
  const view = {
    prompt,
    isInHistory: true,
    hasSaveError: false,
    isDeletionPending: false,
    isContextAvailable: true,
    hasPendingQuestion: true,
    acceptedSubmissionId: null,
    activeContextLabel: 'fix/count · /worktrees/count',
    revision: 1,
    conversation: generateConversation({ requests: [first, second], isWorking: true }),
    offer: null,
  };
  const devaim = createFakeDevaim({
    listProjects: () => Promise.resolve([]),
    fetchSettings: () => Promise.resolve(generateSettings()),
    listQuickPromptModels: () => Promise.resolve(generateModelList()),
    listQuickPrompts: () => Promise.resolve([prompt]),
    readQuickPrompt: () => Promise.resolve(view),
    answerQuickPromptPermission: () => Promise.resolve(),
  });
  const app = createScreenApp({ devaim });
  const { host } = await app.mountScreen(QuickPromptView, { id: prompt.id, isShown: true, focusRequest: {} });
  const allow = () => screen.getAllByRole('button', { name: 'Allow once' })[0] as HTMLElement;
  await screen.findByText('src/invite.ts');
  expect(await listAxeViolations(host)).toEqual([]);

  vi.useFakeTimers();
  try {
    allow().click();
    devaim.emit('quickPromptChanged', {
      id: prompt.id,
      view: { ...view, revision: 2, conversation: { ...view.conversation, requests: [second] } },
    });
    await vi.advanceTimersByTimeAsync(150);
    expect(screen.queryByText('src/invite.ts')).toBeNull();
    expect(allow().getAttribute('aria-disabled')).toBe('true');
    allow().click();
    const immediately = devaim.answerQuickPromptPermission.mock.calls.length;
    await vi.advanceTimersByTimeAsync(400);
    allow().click();

    expect(immediately).toBe(1);
    expect(devaim.answerQuickPromptPermission.mock.calls).toEqual([
      [prompt.id, first.id, { kind: 'once' }],
      [prompt.id, second.id, { kind: 'once' }],
    ]);
  } finally {
    vi.useRealTimers();
  }
});

function fileRead(value: string) {
  return generatePermissionRequest({
    action: 'quick_prompt_read',
    input: { operation: 'file', value },
    resources: [value],
    allowedForAlways: [],
  });
}
