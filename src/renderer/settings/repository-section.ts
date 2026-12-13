import { h } from '#renderer/shared/dom.ts';
import { t } from '#renderer/shared/i18n.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { SettingsContext } from './settings-context.ts';
import { createSettingsForm } from './settings-form.ts';

export function createRepositorySection(context: SettingsContext): Panel {
  return {
    element: h(
      'div',
      { class: 'settings-section' },
      h('h2', { class: 'settings-section-title' }, t('Repository')),
      createSettingsForm({
        context,
        fields: [
          {
            name: 'repoPath',
            label: t('Repository'),
            hint: t('The main clone. Worktrees branch from it, and its GitHub remote completes #12345 references.'),
          },
          { name: 'worktreeDir', label: t('Worktree folder') },
          { name: 'baseBranch', label: t('Base branch') },
          { name: 'setupCommand', label: t('Setup command'), hint: t('Runs in each new worktree. Leave it empty to skip the setup.') },
        ],
      }),
    ),
  };
}
