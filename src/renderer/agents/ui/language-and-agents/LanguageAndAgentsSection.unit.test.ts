import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import type { ModelList } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { generateModelInfo, generateModelList } from '#test-support/generators/model-list.ts';
import { describeMarkup, parseElement } from '#test-support/markup.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import { type ModelSelection, NO_MODELS } from '../../domain/model-choices.ts';
import LanguageAndAgentsSection from './LanguageAndAgentsSection.vue';

const OPUS = generateModelInfo({
  id: 'anthropic/claude-opus-5-5',
  name: 'Claude Opus 5.5',
  providerId: 'anthropic',
  variants: ['high', 'max'],
});
const GPT = generateModelInfo({ id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai', variants: ['low', 'medium', 'high'] });
const LISTED = generateModelList({ models: [OPUS, GPT] });

interface Props {
  appLanguage: 'en' | 'fr';
  agentLanguage: string;
  model: ModelSelection;
  quickPromptAgent: ModelSelection | null;
  isQuickPromptAutoModeOn: boolean;
  isAutoModeOn: boolean;
  areStepsShown: boolean;
  modelList: ModelList;
  quickPromptModelList: ModelList;
  status: Text | null;
}

const SHOWN: Props = {
  appLanguage: 'en',
  agentLanguage: 'French',
  model: { model: 'openai/gpt-5', variant: 'low' },
  quickPromptAgent: null,
  isQuickPromptAutoModeOn: false,
  isAutoModeOn: false,
  areStepsShown: true,
  modelList: LISTED,
  quickPromptModelList: LISTED,
  status: null,
};

function renderSection(props: Partial<Props> = {}, language: 'en' | 'fr' = 'en') {
  const handlers = {
    'onUpdate:appLanguage': vi.fn(),
    'onUpdate:agentLanguage': vi.fn(),
    'onUpdate:model': vi.fn(),
    'onUpdate:isAutoModeOn': vi.fn(),
    'onUpdate:areStepsShown': vi.fn(),
    onSave: vi.fn(),
  };
  const result = renderComponent(LanguageAndAgentsSection, { props: { ...SHOWN, ...props, ...handlers } }, { language });
  return { ...result, handlers };
}

// The markup of the section, with the models above listed and GPT-5 at its low effort: its look comes from its classes,
// and the values of its lists and checkbox are properties, not attributes. Each field keeps an alert for its error,
// hidden while there is none.
const PICKER =
  '<div class="model-picker"><label class="field-inline" for="model"><span class="field-inline-label">Model</span><select id="model" class="select">' +
  '<option value="">OpenCode default</option><optgroup label="Claude API"><option value="anthropic/claude-opus-5-5">Claude Opus 5.5</option></optgroup>' +
  '<optgroup label="openai"><option value="openai/gpt-5">GPT-5</option></optgroup></select></label>' +
  '<label class="field-inline" for="effort"><span class="field-inline-label">Effort</span><select id="effort" class="select select-narrow">' +
  '<option value="">Default</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>' +
  '<p id="model-picker-warning-1" class="model-warning" hidden=""></p></div>';
const MARKUP = [
  '<div class="settings-section"><h2 class="settings-section-title">Language and agents</h2><form class="settings-form">',
  '<div class="field"><label class="field-label" for="app-language">Language of the app</label><select id="app-language" class="select select-narrow" aria-describedby="app-language-hint">',
  '<option value="en">English</option><option value="fr">Français</option></select>',
  '<p id="error" class="form-error" role="alert" hidden=""></p>',
  '<p id="app-language-hint" class="field-hint">The app reloads in the new language. The agents and the terminals keep running.</p></div>',
  '<div class="field"><label class="field-label" for="agent-language">Language of the agents</label><select id="agent-language" class="select select-narrow" aria-describedby="agent-language-hint">',
  '<option value="">Same as my messages</option><option value="English">English</option><option value="French">French</option>',
  '<option value="Spanish">Spanish</option><option value="German">German</option><option value="Italian">Italian</option>',
  '<option value="Portuguese">Portuguese</option><option value="Dutch">Dutch</option></select>',
  '<p id="error" class="form-error" role="alert" hidden=""></p>',
  '<p id="agent-language-hint" class="field-hint">The agents write their messages and reports in this language. Code, branch names and commits stay in English.</p></div>',
  '<fieldset class="field" aria-describedby="model-hint"><legend class="field-label">Default model for new projects</legend>',
  PICKER,
  '<p id="model-hint" class="field-hint">Each project can change it. With “OpenCode default”, OpenCode picks the model, and may pick one of its free models if you turned them on in Model providers. They send your prompts to third parties.</p></fieldset>',
  '<div class="field"><label class="checkbox-option" for="default-auto-mode"><input id="default-auto-mode" type="checkbox" aria-describedby="auto-mode-hint">Turn on auto mode in new projects</label>',
  '<p id="auto-mode-hint" class="field-hint">Auto mode approves the agent permissions without asking. The connectors you turned off stay blocked.</p></div>',
  '<div class="field"><label class="checkbox-option" for="agent-steps"><input id="agent-steps" type="checkbox" aria-describedby="agent-steps-hint">Show the steps of the agent\'s work</label>',
  '<p id="agent-steps-hint" class="field-hint">The agent gives its steps, and the top of the Agent tab shows them. With some models, this takes a few more requests.</p></div>',
  '<fieldset class="field"><legend class="field-label">Quick prompt defaults</legend>',
  '<div class="field"><label class="checkbox-option" for="inherit"><input id="inherit" type="checkbox">Use the default project model and effort</label></div>',
  '<div class="field"><label class="checkbox-option" for="quick-auto"><input id="quick-auto" type="checkbox">Turn on Auto mode for new quick prompts</label></div></fieldset>',
  '<div class="form-actions"><button class="button button-primary" type="submit">Save</button><p class="field-hint" role="status"></p></div>',
  '</form></div>',
].join('');

// Vue generates the ids: only whether they are there counts.
const withoutGeneratedIds = (name: string, value: string) => (['id', 'for', 'aria-describedby'].includes(name) ? '' : value);

describe('LanguageAndAgentsSection', () => {
  it('names each control by its label and describes it by its hint, in the window language, with the values it is given', () => {
    renderSection({ isAutoModeOn: true }, 'fr');

    const read = (role: 'combobox' | 'checkbox' | 'group', name: string, description: string) =>
      screen.getByRole<HTMLSelectElement | HTMLInputElement>(role, { name, description });

    expect({
      title: screen.getByRole('heading', { level: 2 }).textContent,
      appLanguage: read(
        'combobox',
        "Langue de l'application",
        "L'application se recharge dans la nouvelle langue. Les agents et les terminaux continuent de tourner.",
      ).value,
      agentLanguage: read(
        'combobox',
        'Langue des agents',
        'Les agents rédigent leurs messages et rapports dans cette langue. Le code, les noms de branches et les commits restent en anglais.',
      ).value,
      group: read(
        'group',
        'Modèle par défaut des nouveaux projets',
        "Chaque projet peut le changer. Avec «\u00a0Par défaut (OpenCode)\u00a0», OpenCode choisit le modèle, et peut prendre l'un de ses modèles gratuits si vous les avez activés dans «\u00a0Fournisseurs de modèles\u00a0». Ils envoient vos prompts à des tiers.",
      ).textContent.startsWith('Modèle par défaut des nouveaux projets'),
      model: screen.getByRole<HTMLSelectElement>('combobox', { name: 'Modèle' }).value,
      effort: screen.getByRole<HTMLSelectElement>('combobox', { name: 'Effort' }).value,
      isAutoModeOn: (
        read(
          'checkbox',
          'Activer le mode auto dans les nouveaux projets',
          "Le mode auto approuve les permissions de l'agent sans demander. Les connecteurs que vous avez désactivés restent bloqués.",
        ) as HTMLInputElement
      ).checked,
      areStepsShown: (
        read(
          'checkbox',
          "Afficher les étapes du travail de l'agent",
          "L'agent donne ses étapes, et le haut de l'onglet Agent les montre. Avec certains modèles, cela demande quelques requêtes de plus.",
        ) as HTMLInputElement
      ).checked,
      agentLanguages: screen
        .getByRole('combobox', { name: 'Langue des agents' })
        .querySelectorAll('option')
        .values()
        .map((option) => option.textContent)
        .toArray(),
      save: screen.getByRole('button', { name: 'Enregistrer' }).getAttribute('type'),
    }).toEqual({
      title: 'Langue et agents',
      appLanguage: 'en',
      agentLanguage: 'French',
      group: true,
      model: 'openai/gpt-5',
      effort: 'low',
      isAutoModeOn: true,
      areStepsShown: true,
      agentLanguages: ['Comme mes messages', 'Anglais', 'Français', 'Espagnol', 'Allemand', 'Italien', 'Portugais', 'Néerlandais'],
      save: 'submit',
    });
  });

  it('gives each value the user picks, and asks to save on Save', async () => {
    const { handlers } = renderSection();

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language of the app' }), 'Français');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language of the agents' }), 'Spanish');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Model' }), 'Claude Opus 5.5');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Effort' }), 'High');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Turn on auto mode in new projects' }));
    await userEvent.click(screen.getByRole('checkbox', { name: "Show the steps of the agent's work" }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect({
      appLanguage: handlers['onUpdate:appLanguage'].mock.calls,
      agentLanguage: handlers['onUpdate:agentLanguage'].mock.calls,
      model: handlers['onUpdate:model'].mock.calls,
      isAutoModeOn: handlers['onUpdate:isAutoModeOn'].mock.calls,
      areStepsShown: handlers['onUpdate:areStepsShown'].mock.calls,
      saves: handlers.onSave.mock.calls.length,
    }).toEqual({
      appLanguage: [['fr']],
      agentLanguage: [['Spanish']],
      model: [[{ model: 'anthropic/claude-opus-5-5', variant: null }], [{ model: 'openai/gpt-5', variant: 'high' }]],
      isAutoModeOn: [[true]],
      areStepsShown: [[false]],
      saves: 1,
    });
  });

  it('says what the last save did in its status line', () => {
    renderSection({ status: text('settings.agents.saved') });

    expect(screen.getByRole('status').textContent).toBe('Saved. It applies to agents started from now on.');
  });

  it('shows the models as the picker does until the main process lists them', () => {
    renderSection({ modelList: NO_MODELS });

    expect([...screen.getByRole<HTMLSelectElement>('combobox', { name: 'Model' }).options].map((option) => option.textContent)).toEqual([
      'OpenCode default',
      'openai/gpt-5 (not listed)',
    ]);
  });

  it('draws its markup, so that it keeps its look', () => {
    const { container } = renderSection();

    expect(describeMarkup(container.firstElementChild, withoutGeneratedIds)).toEqual(
      describeMarkup(parseElement(MARKUP), withoutGeneratedIds),
    );
  });

  it('has no accessibility violations, with the warning of the model shown', async () => {
    const { container } = renderSection({ model: { model: 'openai/gpt-4o', variant: null } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
