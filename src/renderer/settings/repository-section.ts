import { h } from '#renderer/shared/dom.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { text } from '#shared/i18n/text.ts';
import type { SettingsContext } from './settings-context.ts';
import { createSettingsForm } from './settings-form.ts';

export function createRepositorySection(context: SettingsContext): Panel {
  return {
    element: h(
      'div',
      { class: 'settings-section' },
      h('h2', { class: 'settings-section-title' }, text('common.repository')),
      createSettingsForm({
        context,
        fields: [
          {
            name: 'repoPath',
            label: text('common.repository'),
            hint: text('settings.repository.repositoryHint'),
          },
          { name: 'worktreeDir', label: text('settings.repository.worktreeFolder') },
          { name: 'baseBranch', label: text('settings.repository.baseBranch') },
          { name: 'setupCommand', label: text('settings.repository.setupCommand'), hint: text('settings.repository.setupHint') },
        ],
      }),
    ),
  };
}
