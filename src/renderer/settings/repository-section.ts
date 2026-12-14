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
      h('h2', { class: 'settings-section-title' }, t('common.repository')),
      createSettingsForm({
        context,
        fields: [
          {
            name: 'repoPath',
            label: t('common.repository'),
            hint: t('settings.repository.repositoryHint'),
          },
          { name: 'worktreeDir', label: t('settings.repository.worktreeFolder') },
          { name: 'baseBranch', label: t('settings.repository.baseBranch') },
          { name: 'setupCommand', label: t('settings.repository.setupCommand'), hint: t('settings.repository.setupHint') },
        ],
      }),
    ),
  };
}
