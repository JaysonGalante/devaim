import { devaim } from '#renderer/shared/api.ts';
import { buildButton, buildCard, buildMutedText, buildPill, h, setChildren } from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import { createInlineTerminal } from '#renderer/shared/inline-terminal.ts';
import { fetchModels } from '#renderer/shared/model-catalog.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { OllamaStatus, PullProgress } from '#shared/contract';
import { buildOffPill, buildProviderSwitch, isProviderOn } from './provider-switch.ts';
import type { SettingsContext } from './settings-context.ts';

interface DownloadRow {
  isRunning(): boolean;
  focusCancel(): void;
  update(progress: PullProgress): void;
  finish(): void;
  remove(): void;
}

const OLLAMA_PROVIDER_ID = 'ollama';
const SUGGESTED_MODELS = ['qwen3-coder:30b', 'gpt-oss:20b', 'qwen2.5-coder:7b', 'deepseek-r1:8b', 'llama3.2:3b'];
const START_CHECK_DELAY_MS = 2500;
const BYTES_PER_GIGABYTE = 1e9;

export function createLocalModelsSection(context: SettingsContext): Panel {
  const downloadRows = new Map<string, DownloadRow>();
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
  const switchError = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const downloadError = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const downloads = h('div', { class: 'download-list' });
  const downloadStatus = h('p', { class: 'visually-hidden', role: 'status' });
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
    switchError,
    buildCard(
      { title: t('Download a model') },
      h(
        'form',
        { class: 'field', onSubmit: startDownload },
        h('label', { class: 'field-label', for: nameInput.id }, t('Model to download')),
        h(
          'div',
          { class: 'input-row' },
          nameInput,
          buildButton(t('Download'), () => {}, { variant: 'primary', size: 'regular', type: 'submit' }),
        ),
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
      downloadStatus,
      downloads,
    ),
    buildCard({ title: t('Models on this computer') }, installed),
    terminal.element,
  );
  devaim.onOllamaPullProgress((progress) => downloadRows.get(progress.name)?.update(progress));
  return { element, onShow: loadStatus };

  async function loadStatus(): Promise<void> {
    status = await devaim.fetchOllamaStatus();
    const { isRunning } = status;
    setChildren(statusArea, buildOllamaCard(status));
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

  function buildOllamaCard(ollamaStatus: OllamaStatus): HTMLElement {
    const { isInstalled, isRunning } = ollamaStatus;
    const isOn = isProviderOn(context, OLLAMA_PROVIDER_ID);
    const card = buildCard(
      {
        title: 'Ollama',
        actions: [
          buildPill(isRunning ? t('Running') : isInstalled ? t('Not running') : t('Not installed'), isRunning ? 'success' : 'neutral'),
          isOn ? null : buildOffPill(),
          !isInstalled
            ? buildButton(
                t('Install Ollama'),
                () => terminal.run('ollama-install', t('devaim installs Ollama. It may ask for your password.')),
                { disabled: !isOn },
              )
            : null,
          isInstalled && !isRunning ? buildButton(t('Start Ollama'), startOllama, { disabled: !isOn }) : null,
          buildProviderSwitch(context, {
            providerId: OLLAMA_PROVIDER_ID,
            label: 'Ollama',
            errorArea: switchError,
            onToggled: () => card.replaceWith(buildOllamaCard(ollamaStatus)),
          }),
        ],
      },
      h(
        'p',
        { class: 'field-hint' },
        isRunning
          ? t('Ollama answers on 127.0.0.1:11434.')
          : isInstalled
            ? t('Start Ollama to download and use models. It runs while devaim is open.')
            : t('Ollama is not installed. Install it here, or from ollama.com.'),
      ),
    );
    return card;
  }

  function addDownloadRow(name: string): DownloadRow {
    const statusText = h('span', { class: 'muted download-status' });
    let isRunning = true;
    const meterFill = h('div', { class: 'meter-fill tone-accent' });
    const meter = h(
      'div',
      {
        class: 'meter',
        role: 'progressbar',
        'aria-label': t('Download of {name}', { name }),
        'aria-valuemin': '0',
        'aria-valuemax': '100',
      },
      meterFill,
    );
    const cancelButton = buildButton(t('Cancel'), () => devaim.cancelOllamaPull(name), {
      variant: 'quiet',
      ariaLabel: t('Cancel the download of {name}', { name }),
    });
    const row = h(
      'div',
      { class: 'download-row' },
      h('div', { class: 'download-header' }, h('span', { class: 'mono model-name' }, name), statusText, cancelButton),
      meter,
    );
    downloads.append(row);
    const keepFocusInSection = () => {
      if (row.contains(document.activeElement)) nameInput.focus();
    };
    const downloadRow: DownloadRow = {
      isRunning: () => isRunning,
      focusCancel: () => cancelButton.focus(),
      update({ status: progressStatus, completed, total }) {
        const percent = total ? Math.round(((completed ?? 0) / total) * 100) : null;
        statusText.textContent = percent === null ? progressStatus : `${progressStatus} · ${percent}%`;
        if (percent === null) {
          meter.removeAttribute('aria-valuenow');
          return;
        }
        meter.setAttribute('aria-valuenow', String(percent));
        meterFill.style.width = `${percent}%`;
      },
      finish() {
        isRunning = false;
        keepFocusInSection();
        cancelButton.remove();
        downloadRow.update({ name, status: t('downloaded'), completed: 1, total: 1 });
      },
      remove() {
        isRunning = false;
        keepFocusInSection();
        row.remove();
        if (downloadRows.get(name) === downloadRow) downloadRows.delete(name);
      },
    };
    downloadRow.update({ name, status: t('starting'), completed: null, total: null });
    downloadRows.set(name, downloadRow);
    return downloadRow;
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
    const runningRow = downloadRows.get(name);
    if (runningRow?.isRunning()) {
      showDownloadError(t('{name} is already downloading.', { name }));
      runningRow.focusCancel();
      return;
    }
    runningRow?.remove();
    const downloadRow = addDownloadRow(name);
    downloadStatus.textContent = t('Downloading {name}…', { name });
    try {
      const result = await devaim.pullOllamaModel(name);
      if (result === 'cancelled') {
        downloadRow.remove();
        downloadStatus.textContent = t('The download of {name} is cancelled.', { name });
        nameInput.focus();
      } else {
        downloadRow.finish();
        downloadStatus.textContent = t('{name} is downloaded.', { name });
        fetchModels({ refresh: true }).catch(() => {});
      }
    } catch (error) {
      downloadRow.remove();
      showDownloadError(formatError(error));
    }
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
