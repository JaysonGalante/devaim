import { devaim } from '#renderer/shared/api.ts';
import { buildButton, buildCard, buildMutedText, buildPill, h, setChildren } from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import { createInlineTerminal } from '#renderer/shared/inline-terminal.ts';
import { fetchModels } from '#renderer/shared/model-catalog.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { OllamaStatus, PullProgress } from '#shared/contract';

const SUGGESTED_MODELS = ['qwen3-coder:30b', 'gpt-oss:20b', 'qwen2.5-coder:7b', 'deepseek-r1:8b', 'llama3.2:3b'];
const START_CHECK_DELAY_MS = 2500;
const BYTES_PER_GIGABYTE = 1e9;

export function createLocalModelsSection(): Panel {
  const progressByModel = new Map<string, PullProgress>();
  let status: OllamaStatus | null = null;
  const statusArea = h('div');
  const nameInput = h('input', {
    id: 'ollama-model',
    class: 'input',
    type: 'text',
    placeholder: 'qwen3-coder:30b',
    autocomplete: 'off',
    spellcheck: 'false',
  });
  const downloadError = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const downloads = h('div', { class: 'download-list', 'aria-live': 'polite' });
  const installed = h('div', { class: 'model-list' });
  const terminal = createInlineTerminal({ onExit: loadStatus });
  const element = h(
    'div',
    { class: 'settings-section' },
    h('h2', { class: 'settings-section-title' }, t('Local models')),
    h(
      'p',
      { class: 'muted' },
      t(
        'Run a model on this computer with Ollama: nothing leaves your machine. Pick it in a project’s Model menu, where it shows as ollama/<name>.',
      ),
    ),
    statusArea,
    buildCard(
      { title: t('Download a model') },
      h(
        'form',
        { class: 'input-row', onSubmit: startDownload },
        nameInput,
        buildButton(t('Download'), () => {}, { variant: 'primary', size: 'regular', type: 'submit' }),
      ),
      h(
        'div',
        { class: 'label-row' },
        SUGGESTED_MODELS.map((name) =>
          h('button', { class: 'pill pill-button', type: 'button', onClick: () => (nameInput.value = name) }, name),
        ),
      ),
      h(
        'p',
        { class: 'field-hint' },
        t('The agents need a model with tool calling, such as qwen3-coder or gpt-oss. Larger models need more memory.'),
      ),
      downloadError,
      downloads,
    ),
    buildCard({ title: t('Models on this computer') }, installed),
    terminal.element,
  );
  devaim.onOllamaPullProgress((progress) => {
    progressByModel.set(progress.name, progress);
    renderDownloads();
  });
  return { element, onShow: loadStatus };

  async function loadStatus(): Promise<void> {
    status = await devaim.fetchOllamaStatus();
    const { isInstalled, isRunning } = status;
    setChildren(
      statusArea,
      buildCard(
        {
          title: 'Ollama',
          actions: [
            buildPill(isRunning ? t('Running') : isInstalled ? t('Stopped') : t('Not installed'), isRunning ? 'success' : 'neutral'),
            !isInstalled
              ? buildButton(t('Install Ollama'), () => terminal.run('ollama-install', t('Installs Ollama with Homebrew.')))
              : null,
            isInstalled && !isRunning ? buildButton(t('Start Ollama'), startOllama) : null,
          ],
        },
        h(
          'p',
          { class: 'field-hint' },
          isRunning
            ? t('Ollama answers on 127.0.0.1:11434.')
            : isInstalled
              ? t('Start Ollama to download and use models. It runs while devaim is open.')
              : t('Ollama is not installed. Install it with Homebrew, or from ollama.com.'),
        ),
      ),
    );
    setChildren(
      installed,
      !isRunning
        ? buildMutedText(t('Start Ollama to list your models.'))
        : status.models.length === 0
          ? buildMutedText(t('No model yet.'))
          : status.models.map((model) =>
              h(
                'div',
                { class: 'model-row' },
                h('span', { class: 'mono model-name' }, model.name),
                h(
                  'span',
                  { class: 'muted' },
                  [model.parameterSize, model.quantization, `${(model.sizeBytes / BYTES_PER_GIGABYTE).toFixed(1)} GB`]
                    .filter(Boolean)
                    .join(' · '),
                ),
                buildButton(t('Delete'), () => deleteModel(model.name), { variant: 'danger-quiet' }),
              ),
            ),
    );
  }

  function renderDownloads(): void {
    setChildren(
      downloads,
      [...progressByModel.values()].map((progress) => {
        const percent = progress.total ? Math.round(((progress.completed ?? 0) / progress.total) * 100) : null;
        return h(
          'div',
          { class: 'download-row' },
          h(
            'div',
            { class: 'card-header' },
            h('span', { class: 'mono model-name' }, progress.name),
            h('span', { class: 'muted' }, percent === null ? progress.status : `${progress.status} · ${percent}%`),
            progress.isDone ? null : buildButton(t('Cancel'), () => devaim.cancelOllamaPull(progress.name), { variant: 'quiet' }),
          ),
          h(
            'div',
            {
              class: 'meter',
              role: 'progressbar',
              'aria-label': t('Download of {name}', { name: progress.name }),
              'aria-valuemin': '0',
              'aria-valuemax': '100',
              'aria-valuenow': String(percent ?? 0),
            },
            h('div', { class: 'meter-fill tone-accent', style: `width: ${percent ?? 0}%` }),
          ),
        );
      }),
    );
  }

  async function startDownload(event: Event): Promise<void> {
    event.preventDefault();
    const name = nameInput.value.trim();
    if (!name) return;
    downloadError.hidden = true;
    if (!status?.isRunning) {
      showDownloadError(t('Start Ollama first.'));
      return;
    }
    progressByModel.set(name, { name, status: 'starting', completed: null, total: null });
    renderDownloads();
    try {
      await devaim.pullOllamaModel(name);
      progressByModel.set(name, { name, status: 'downloaded', completed: 1, total: 1, isDone: true });
      fetchModels({ refresh: true }).catch(() => {});
    } catch (error) {
      progressByModel.delete(name);
      showDownloadError(formatError(error));
    }
    renderDownloads();
    loadStatus();
  }

  function startOllama(): void {
    terminal.run('ollama-serve', t('Ollama runs here while devaim is open.'));
    setTimeout(loadStatus, START_CHECK_DELAY_MS);
  }

  async function deleteModel(name: string): Promise<void> {
    try {
      if (await devaim.deleteOllamaModel(name)) {
        loadStatus();
        fetchModels({ refresh: true }).catch(() => {});
      }
    } catch (error) {
      showDownloadError(formatError(error));
    }
  }

  function showDownloadError(message: string): void {
    downloadError.textContent = message;
    downloadError.hidden = false;
  }
}
