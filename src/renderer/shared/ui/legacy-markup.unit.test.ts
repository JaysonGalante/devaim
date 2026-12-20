import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { type Component, defineComponent, nextTick, h as vueH } from 'vue';
import { createGateways, createQueryClient } from '#renderer/main.ts';
import { UserFacingError } from '#shared/errors.ts';
import { type Text, rawText, text } from '#shared/i18n/text.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { describeMarkup } from '#test-support/markup.ts';
import { renderComponent } from '#test-support/render-component.ts';
import BaseArticleCard from './BaseArticleCard.vue';
import BaseButton from './BaseButton.vue';
import BaseCard from './BaseCard.vue';
import BaseCheckboxList from './BaseCheckboxList.vue';
import BaseDialog from './BaseDialog.vue';
import BaseErrorMessage from './BaseErrorMessage.vue';
import BaseErrorText from './BaseErrorText.vue';
import BaseHint from './BaseHint.vue';
import BaseIcon from './BaseIcon.vue';
import BaseIconButton from './BaseIconButton.vue';
import BaseLinkButton from './BaseLinkButton.vue';
import BaseMenu from './BaseMenu.vue';
import BasePill from './BasePill.vue';
import BasePillButton from './BasePillButton.vue';
import BaseSectionHeader from './BaseSectionHeader.vue';
import BaseSectionedLayout from './BaseSectionedLayout.vue';
import BaseSplitPanes from './BaseSplitPanes.vue';
import BaseStatusMessage from './BaseStatusMessage.vue';
import BaseSubsectionHeader from './BaseSubsectionHeader.vue';
import BaseSwitch from './BaseSwitch.vue';
import BaseTabs from './BaseTabs.vue';
import BaseToolbar from './BaseToolbar.vue';
import BaseViewHeader from './BaseViewHeader.vue';
import BaseWarningText from './BaseWarningText.vue';
import type { ButtonSize, ButtonVariant } from './buttons.ts';
import { ICONS, type IconName } from './icons.ts';
import type { ViewPart } from './layouts.ts';
import type { MenuItem } from './overlays.ts';
import type { Tone } from './tones.ts';
import { buildButton, buildCard, buildErrorText, buildPill, buildSwitch, buildToolbar, buildViewHeader, h } from '../dom.ts';
import { buildIcon } from '../icons.ts';
import { buildMenuButton, openMenu } from '../menu.ts';
import { openModal } from '../modal.ts';
import { createSectionedView } from '../sectioned-view.ts';
import { createSplitPanes } from '../split-panes.ts';
import { createTabGroup } from '../tab-group.ts';
import { connectWindowData } from '../window-data.ts';

// The legacy builders render their texts in the language of the app, which they read from the window data. A screen
// keeps its look when it moves to Vue only if the Base components draw the markup that the builders draw: this file
// goes when the builders go (#133, step 5).
connectWindowData({ queryClient: createQueryClient(), ...createGateways(createFakeDevaim()) });

describe('the Base components draw the markup of the legacy builders', () => {
  it.each<{ variant: ButtonVariant; size: ButtonSize; type: 'button' | 'submit'; title?: Text; ariaLabel?: Text; disabled?: boolean }>([
    { variant: 'default', size: 'small', type: 'button' },
    { variant: 'primary', size: 'regular', type: 'submit' },
    { variant: 'quiet', size: 'small', type: 'button', title: text('common.close') },
    { variant: 'danger-quiet', size: 'regular', type: 'button', ariaLabel: text('settings.skills.removeLabel', { name: 'triage' }) },
    { variant: 'default', size: 'small', type: 'button', disabled: true },
  ])('BaseButton: the $variant $size $type button of buildButton()', ({ disabled = false, ...options }) => {
    const legacy = buildButton(text('common.save'), () => undefined, { ...options, disabled });

    const vue = drawComponent(BaseButton, { label: text('common.save'), ...options }, disabled ? { disabled } : {});

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it.each<Tone | undefined>([undefined, 'success', 'warning', 'danger', 'accent', 'neutral'])(
    'BasePill: the %s pill of buildPill()',
    (tone) => {
      const legacy = buildPill(text('common.running'), tone);

      const vue = drawComponent(BasePill, { label: text('common.running'), tone });

      expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
    },
  );

  it('BasePillButton: the suggested models of the old Settings → Local models', () => {
    const legacy = h('button', { class: 'pill pill-button', type: 'button' }, 'qwen3-coder:30b');

    const vue = drawComponent(BasePillButton, { label: 'qwen3-coder:30b' });

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it.each(Object.keys(ICONS) as IconName[])('BaseIcon: the %s icon of buildIcon()', (name) => {
    const legacy = buildIcon(name);

    const vue = drawComponent(BaseIcon, { name });

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it('BaseIconButton: the icon buttons of the sidebar', () => {
    const legacy = h(
      'button',
      { class: 'icon-button', type: 'button', title: text('common.newProject'), 'aria-label': text('common.newProject') },
      buildIcon('plus'),
    );

    const vue = drawComponent(BaseIconButton, { icon: 'plus', label: text('common.newProject') });

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it('BaseLinkButton: the link buttons of the screens', () => {
    const legacy = h('button', { class: 'link-button', type: 'button' }, text('settings.about.seeRelease'));

    const vue = drawComponent(BaseLinkButton, { label: text('settings.about.seeRelease') });

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it.each<{ label: string; error: unknown }>([
    { label: 'user-facing', error: new UserFacingError('settings.memories.deleted') },
    { label: 'unexpected', error: new Error('Disk full') },
  ])('BaseErrorMessage: the $label error of buildErrorText()', ({ error }) => {
    const legacy = buildErrorText(error);

    const vue = drawComponent(BaseErrorMessage, { error });

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it.each<{ label: string; message: Text | null }>([
    { label: 'empty', message: null },
    { label: 'saying', message: text('settings.form.saved') },
  ])('BaseStatusMessage: the small status line of the Settings forms, $label', ({ message }) => {
    const legacy = h('p', { class: 'field-hint', role: 'status' }, message);

    const vue = drawComponent(BaseStatusMessage, { message, isSmall: true });

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it('BaseStatusMessage: the small status line turned into an error, as the download status of Settings → About', () => {
    const message = text('errors.updates.incompleteDownload', { name: 'devaim.deb' });
    const legacy = h('p', { class: 'field-hint form-error', role: 'status' }, message);

    const vue = drawComponent(BaseStatusMessage, { message, isSmall: true, isError: true });

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it.each<{ label: string; hint: Text | null }>([
    { label: 'empty', hint: null },
    { label: 'saying', hint: text('settings.about.checked', { time: 'just now' }) },
  ])('BaseHint: the hint line of the old screens, $label', ({ hint }) => {
    const legacy = h('p', { class: 'field-hint' }, hint);

    const vue = drawComponent(BaseHint, { message: hint });

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it('BaseHint: the hint line that ends with a link button, as on the Claude plan card of the old Settings → Model providers', () => {
    const legacy = h(
      'p',
      { class: 'field-hint' },
      text('settings.claudeSubscription.tokenHint'),
      ' ',
      h('button', { class: 'link-button', type: 'button' }, text('settings.claudeSubscription.logOutInAccounts')),
    );

    const vue = drawComponent(
      BaseHint,
      { message: text('settings.claudeSubscription.tokenHint') },
      {},
      { default: () => vueH(BaseLinkButton, { label: text('settings.claudeSubscription.logOutInAccounts') }) },
    );

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it('BaseWarningText: the warning of the Claude plan card of the old Settings → Model providers, which no one announces', () => {
    const message = text('settings.claudeSubscription.apiKeyOverride', { variable: 'ANTHROPIC_API_KEY' });
    const legacy = h('p', { class: 'banner banner-inline' }, message);

    const vue = drawComponent(BaseWarningText, { message });

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it('BaseErrorText: the error line of the old screens that no one announces, such as the conflict of a Confluence page', () => {
    const message = text('dri.confluencePages.conflictHint');
    const legacy = h('p', { class: 'form-error' }, message);

    const vue = drawComponent(BaseErrorText, { message });

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });
});

describe('the layout components draw the markup of the legacy builders', () => {
  const withoutIds = (name: string, value: string) => (['id', 'aria-controls', 'aria-labelledby'].includes(name) ? 'an id' : value);
  const TABS: Array<ViewPart<'agent' | 'review'>> = [
    { id: 'agent', label: text('common.agent') },
    { id: 'review', label: text('projects.workspace.review') },
  ];

  it.each<{ shape: string; title?: Text; count?: number; label?: Text }>([
    { shape: 'titled, with a count and an action', title: text('settings.memories.title'), count: 3 },
    { shape: 'titled', title: text('settings.memories.title') },
    { shape: 'untitled, named by its label', label: text('settings.memories.title') },
  ])('BaseCard: the $shape card of buildCard()', ({ title, count, label }) => {
    const action = title !== undefined && count !== undefined;
    const legacy = buildCard(
      { title, titleId: 'memories', count, label, actions: action ? [buildButton(text('common.save'), () => undefined)] : [] },
      h('p', {}, 'Remember'),
    );

    const vue = drawComponent(
      BaseCard,
      { title, titleId: 'memories', count, label },
      {},
      {
        default: () => vueH('p', 'Remember'),
        ...(action ? { actions: () => vueH(BaseButton, { label: text('common.save') }) } : {}),
      },
    );

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it('BaseArticleCard: the card of a repository in the old Settings → Repositories, named by its title, with its buttons grouped', () => {
    const legacy = h(
      'article',
      { class: 'card', 'aria-labelledby': 'repo-card-title-default' },
      h(
        'div',
        { class: 'card-header' },
        h(
          'h3',
          { id: 'repo-card-title-default', class: 'card-title' },
          'devaim',
          buildPill(text('settings.repositories.default'), 'accent'),
        ),
        h(
          'div',
          { class: 'toolbar-actions' },
          buildButton(text('settings.repositories.edit'), () => undefined),
          buildButton(text('settings.repositories.remove'), () => undefined, { variant: 'danger-quiet' }),
        ),
      ),
      h('p', {}, '/git/devaim'),
    );

    const vue = drawComponent(
      BaseArticleCard,
      { isNamedByTitle: true },
      {},
      {
        title: () => ['devaim', vueH(BasePill, { label: text('settings.repositories.default'), tone: 'accent' })],
        buttons: () => [
          vueH(BaseButton, { label: text('settings.repositories.edit') }),
          vueH(BaseButton, { label: text('settings.repositories.remove'), variant: 'danger-quiet' }),
        ],
        default: () => vueH('p', '/git/devaim'),
      },
    );

    expect(describeMarkup(vue, withoutIds)).toEqual(describeMarkup(legacy, withoutIds));
  });

  it('BaseArticleCard: the card of the form that adds a repository in the old Settings → Repositories, with no name', () => {
    const legacy = h(
      'article',
      { class: 'card' },
      h('div', { class: 'card-header' }, h('h3', { class: 'card-title' }, text('settings.repositories.add'))),
      h('form', { class: 'settings-form' }),
    );

    const vue = drawComponent(
      BaseArticleCard,
      { title: text('settings.repositories.add') },
      {},
      { default: () => vueH('form', { class: 'settings-form' }) },
    );

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it('BaseArticleCard: the card of a provider in the old Settings → Model providers, with its company and its switch after its title', () => {
    const useChatGpt = text('settings.providers.useProvider', { provider: 'ChatGPT' });
    const legacy = h(
      'article',
      { class: 'card provider-card' },
      h(
        'div',
        { class: 'card-header' },
        h('h3', { class: 'card-title' }, 'ChatGPT'),
        h('span', { class: 'muted provider-company' }, 'OpenAI'),
        h('input', { class: 'switch', type: 'checkbox', role: 'switch', checked: true, 'aria-label': useChatGpt }),
      ),
      h('div', { class: 'label-row' }, buildPill(text('domain.providers.connection.signedIn'), 'success')),
    );

    const vue = drawComponent(
      BaseArticleCard,
      { title: 'ChatGPT' },
      { class: 'provider-card' },
      {
        actions: () => [
          vueH('span', { class: 'muted provider-company' }, 'OpenAI'),
          vueH(BaseSwitch, { label: useChatGpt, isAlone: true, modelValue: true }),
        ],
        default: () =>
          vueH('div', { class: 'label-row' }, vueH(BasePill, { label: text('domain.providers.connection.signedIn'), tone: 'success' })),
      },
    );

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it('BaseArticleCard: the Claude plan card of the old Settings → Model providers, whose title can take the focus', () => {
    const legacy = h(
      'article',
      { class: 'card' },
      h(
        'div',
        { class: 'card-header' },
        h('h3', { class: 'card-title', tabindex: '-1' }, text('domain.providers.claudeAgent.label')),
        h('span', { class: 'muted' }, 'Anthropic'),
        buildPill(text('common.connected'), 'success'),
      ),
    );

    const vue = drawComponent(
      BaseArticleCard,
      { title: text('domain.providers.claudeAgent.label'), isTitleFocusable: true },
      {},
      {
        actions: () => [
          vueH('span', { class: 'muted' }, 'Anthropic'),
          vueH(BasePill, { label: text('common.connected'), tone: 'success' }),
        ],
      },
    );

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it('BaseSectionHeader: the header of the old sections, with its actions, such as Settings → History', () => {
    const legacy = h(
      'div',
      { class: 'card-header' },
      h('h2', { class: 'settings-section-title' }, text('settings.history.title')),
      buildButton(text('common.refresh'), () => undefined, { variant: 'quiet' }),
    );

    const vue = drawComponent(
      BaseSectionHeader,
      { title: text('settings.history.title') },
      {},
      { default: () => vueH(BaseButton, { label: text('common.refresh'), variant: 'quiet' }) },
    );

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it('BaseSectionHeader: the header of the old sections, with no action, such as Settings → Connectors', () => {
    const legacy = h('div', { class: 'card-header' }, h('h2', { class: 'settings-section-title' }, text('common.connectors')));

    const vue = drawComponent(BaseSectionHeader, { title: text('common.connectors') });

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it('BaseSubsectionHeader: the header of a part of the old sections, such as the form of Settings → Connectors', () => {
    const legacy = h('div', { class: 'card-header' }, h('h3', { class: 'card-title' }, text('settings.memories.newMemory')));

    const vue = drawComponent(BaseSubsectionHeader, { title: text('settings.memories.newMemory') });

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it('BaseToolbar: the panel toolbar of buildToolbar()', () => {
    const legacy = buildToolbar(
      rawText('docs/brief.md'),
      buildButton(text('common.close'), () => undefined, { variant: 'quiet' }),
    );

    const vue = drawComponent(
      BaseToolbar,
      { title: rawText('docs/brief.md') },
      {},
      {
        default: () => vueH(BaseButton, { label: text('common.close'), variant: 'quiet' }),
      },
    );

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it('BaseViewHeader: the view header of buildViewHeader()', () => {
    const legacy = buildViewHeader({
      title: text('common.scheduledTasks'),
      description: text('scheduling.tasks.description'),
      actions: [buildButton(text('scheduling.tasks.newTask'), () => undefined, { variant: 'primary', size: 'regular' })],
    });

    const vue = drawComponent(
      BaseViewHeader,
      { title: text('common.scheduledTasks'), description: text('scheduling.tasks.description') },
      {},
      {
        actions: () => vueH(BaseButton, { label: text('scheduling.tasks.newTask'), variant: 'primary', size: 'regular' }),
      },
    );

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it('BaseSplitPanes: the two panes and the divider of createSplitPanes(), with the range it adds to the divider', () => {
    const legacy = createSplitPanes(h('p', {}, 'Brief'), h('p', {}, 'Diff'), { storageKey: 'legacy-markup-split' });
    const withoutRange = (name: string, value: string) => (['aria-valuemin', 'aria-valuemax'].includes(name) ? null : value);

    const vue = drawComponent(BaseSplitPanes, { modelValue: 0.5 }, {}, { start: () => vueH('p', 'Brief'), end: () => vueH('p', 'Diff') });

    expect(describeMarkup(vue, withoutRange)).toEqual(describeMarkup(legacy, withoutRange));
  });

  it('BaseTabs: the tab strip of createTabGroup()', () => {
    const legacy = createTabGroup(
      TABS.map(({ id, label }) => ({ id, label, create: () => ({ element: h('p', {}, id) }) })),
      { label: text('projects.workspace.terminals'), idPrefix: 'project' },
    ).element.firstElementChild;

    const vue = drawComponent(
      BaseTabs,
      { tabs: TABS, label: text('projects.workspace.terminals'), modelValue: 'agent' },
      {},
      {
        agent: () => vueH('p', 'agent'),
      },
    ).firstElementChild;

    expect(describeMarkup(vue ?? document.body, withoutIds)).toEqual(describeMarkup(legacy ?? document.body, withoutIds));
  });

  it('BaseSectionedLayout: the navigation of createSectionedView()', () => {
    const legacyView = createSectionedView({
      header: h('h1', {}, 'Settings'),
      sections: TABS.map(({ id, label }) => ({ id, label, create: () => ({ element: h('p', {}, id) }) })),
      storageKey: 'legacy-markup-sections',
      navLabel: text('settings.view.navLabel'),
    });
    legacyView.show('review');

    const vue = drawComponent(
      BaseSectionedLayout,
      { sections: TABS, navLabel: text('settings.view.navLabel'), modelValue: 'review' },
      {},
      {
        header: () => vueH('h1', 'Settings'),
        review: () => vueH('p', 'review'),
      },
    );

    expect(describeMarkup(vue.querySelector('nav') ?? document.body)).toEqual(
      describeMarkup(legacyView.element.querySelector('nav') ?? document.body),
    );
  });
});

describe('the Base components draw the look of the legacy builders, with the accessibility wiring they add', () => {
  it('BaseSwitch: the switch card of buildSwitch(), its hint describing the switch instead of naming it', () => {
    const label = text('settings.providers.freeModels');
    const hint = text('settings.providers.freeModelsHint');
    const legacy = buildSwitch({ id: 'free-models', label, hint, checked: true, onChange: () => undefined });
    const withoutWiring = (name: string, value: string) =>
      ['id', 'aria-hidden', 'aria-describedby'].includes(name) ? null : name === 'for' ? 'the switch' : value;

    const vue = drawComponent(BaseSwitch, { label, hint, modelValue: true });

    expect(describeMarkup(vue, withoutWiring)).toEqual(describeMarkup(legacy, withoutWiring));
  });

  it.each([
    { label: 'on', isOn: true },
    { label: 'off', isOn: false },
  ])(
    'BaseSwitch: the provider switch $label of the old Settings → Model providers, alone, which the focus no longer finds by a key',
    ({ isOn }) => {
      const label = text('settings.providers.useProvider', { provider: 'Ollama' });
      const legacy = h('input', {
        class: 'switch',
        type: 'checkbox',
        role: 'switch',
        checked: isOn,
        'aria-label': label,
        'data-focus-key': 'provider-switch-ollama',
      });
      const withoutFocusKey = (name: string, value: string) => (name === 'data-focus-key' ? null : value);

      const vue = drawComponent(BaseSwitch, { label, isAlone: true, modelValue: isOn });

      expect({ markup: describeMarkup(vue, withoutFocusKey), checked: (vue as HTMLInputElement).checked }).toEqual({
        markup: describeMarkup(legacy, withoutFocusKey),
        checked: legacy.checked,
      });
    },
  );

  it('BaseCheckboxList: the checkbox rows of the old Import section, each hint describing its checkbox instead of naming it', () => {
    const items = [
      {
        value: 'memories',
        label: text('domain.importItems.memories.label'),
        hint: text('domain.importItems.memories.description'),
        count: 0,
      },
      {
        value: 'commands',
        label: text('domain.importItems.commands.label'),
        hint: text('domain.importItems.commands.description'),
        count: 2,
      },
    ] as const;
    const drawCount = (count: number) =>
      count === 0 ? buildPill(text('settings.import.nothingFound'), 'neutral') : buildPill(String(count), 'accent');
    // The rows as settings/import-section.ts drew them, before Import moved to Vue.
    const legacy = h(
      'ul',
      { class: 'connector-list' },
      items.map(({ value, label, hint, count }) =>
        h(
          'li',
          { class: 'connector' },
          h('input', { id: `import-${value}`, type: 'checkbox', checked: count > 0, disabled: count === 0, onChange: () => undefined }),
          h(
            'label',
            { class: 'connector-text', for: `import-${value}` },
            h('span', { class: 'connector-name' }, label),
            h('span', { class: 'muted' }, hint),
          ),
          drawCount(count),
        ),
      ),
    );
    const withoutWiring = (name: string, value: string) =>
      ['id', 'aria-hidden', 'aria-describedby'].includes(name) ? null : name === 'for' ? 'the checkbox' : value;
    const options = items.map(({ value, label, hint, count }) => ({ value, label, hint, disabled: count === 0 }));
    const counts = new Map<string, number>(items.map(({ value, count }) => [value, count]));
    const ImportRows = defineComponent(
      () => () =>
        vueH(
          BaseCheckboxList,
          { options, modelValue: ['commands'] },
          {
            after: ({ option }: { option: { value: string } }) => {
              const count = counts.get(option.value) ?? 0;
              return vueH(
                BasePill,
                count === 0 ? { label: text('settings.import.nothingFound'), tone: 'neutral' } : { label: String(count), tone: 'accent' },
              );
            },
          },
        ),
    );

    const vue = drawComponent(ImportRows, {});

    expect(describeMarkup(vue, withoutWiring)).toEqual(describeMarkup(legacy, withoutWiring));
  });

  const MENU_LABEL = text('projects.sidebar.actionsLabel', { name: 'Releases' });
  const MENU_ITEMS: Array<MenuItem<'rename' | 'delete'>> = [
    { id: 'rename', label: text('projects.sidebar.rename') },
    { id: 'delete', label: text('projects.sidebar.deleteFolder'), isDanger: true },
  ];
  const LEGACY_MENU_ITEMS = MENU_ITEMS.map(({ label, isDanger }) => ({ label, isDanger, onSelect: () => undefined }));
  const withoutIds = (name: string, value: string) => (['id', 'aria-controls', 'aria-labelledby'].includes(name) ? null : value);

  it.each([false, true])('BaseMenu: the row menu button of buildMenuButton(), with an id; disabled: %s', (disabled) => {
    const legacy = buildMenuButton(MENU_LABEL, disabled, LEGACY_MENU_ITEMS);

    const vue = drawComponent(BaseMenu, { label: MENU_LABEL, items: MENU_ITEMS }, disabled ? { disabled } : {});

    expect(describeMarkup(vue, withoutIds)).toEqual(describeMarkup(legacy, withoutIds));
  });

  it('BaseMenu: the menu of openMenu(), named by its button', async () => {
    const anchor = document.body.appendChild(buildMenuButton(MENU_LABEL, false, LEGACY_MENU_ITEMS));
    openMenu(anchor, LEGACY_MENU_ITEMS);
    const legacy = screen.getByRole('menu');
    const legacyMarkup = describeMarkup(legacy, withoutIds);
    legacy.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    anchor.remove();

    await userEvent.click(drawComponent(BaseMenu, { label: MENU_LABEL, items: MENU_ITEMS }));

    const vue = screen.getByRole('menu', { name: 'Actions for Releases' });
    expect(describeMarkup(vue, withoutIds)).toEqual(legacyMarkup);
  });

  it.each([
    { isForm: true, tag: 'form' as const },
    { isForm: false, tag: 'div' as const },
  ])(
    'BaseDialog: the dialog of openModal(), its content in a $tag, named by its title instead of a copy of it',
    async ({ isForm, tag }) => {
      const title = text('projects.moveProject.title');
      void openModal<true>(
        title,
        () =>
          h(
            tag,
            { class: 'dialog-form' },
            h('h2', { class: 'dialog-title' }, title),
            h('p', { id: 'move-summary' }, 'The project moves to another repository.'),
            h(
              'div',
              { class: 'dialog-footer' },
              buildButton(text('common.cancel'), () => undefined, { variant: 'quiet', size: 'regular' }),
            ),
          ),
        { size: 'narrow', describedBy: ['move-summary'] },
      );
      const withoutNaming = (name: string, value: string) => (['id', 'aria-label', 'aria-labelledby'].includes(name) ? null : value);
      const legacy = screen.getByRole<HTMLDialogElement>('dialog', { name: 'Move project' });
      const legacyMarkup = describeMarkup(legacy, withoutNaming);
      legacy.close();

      renderComponent(BaseDialog, {
        props: { title, open: true, size: 'narrow', describedBy: ['move-summary'], isForm },
        slots: {
          default: () => vueH('p', { id: 'move-summary' }, 'The project moves to another repository.'),
          footer: () => vueH(BaseButton, { label: text('common.cancel'), variant: 'quiet', size: 'regular' }),
        },
      });
      await nextTick();

      expect(describeMarkup(screen.getByRole('dialog', { name: 'Move project' }), withoutNaming)).toEqual(legacyMarkup);
    },
  );
});

function drawComponent(
  component: Component,
  props: Record<string, unknown>,
  attrs: Record<string, unknown> = {},
  slots: Record<string, () => unknown> = {},
): Element {
  const { container } = renderComponent(component, { props, attrs, slots });
  const element = container.firstElementChild;
  if (!element) throw new Error('The component drew nothing.');
  return element;
}
