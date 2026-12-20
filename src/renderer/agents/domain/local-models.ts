import type { OllamaModel, OllamaStatus, PullProgress } from '#shared/contract';
import { type Text, joinTexts, text } from '#shared/i18n/text.ts';

// The id of Ollama among the model providers, which its switch turns on or off.
export const OLLAMA_PROVIDER_ID = 'ollama';

// The models Settings → Local models suggests, which fill the field of the model to download: models with tool
// calling, from the largest to the smallest.
export const SUGGESTED_MODELS: readonly string[] = ['qwen3-coder:30b', 'gpt-oss:20b', 'qwen2.5-coder:7b', 'deepseek-r1:8b', 'llama3.2:3b'];

const BYTES_PER_GIGABYTE = 1e9;

// What the Ollama card says of Ollama: its pill, the program it offers to run, and the hint under it.
export interface OllamaState {
  readonly pill: Text;
  readonly isRunning: boolean;
  readonly action: 'install' | 'start' | null;
  readonly hint: Text;
}

export function describeOllama({ isInstalled, isRunning }: Pick<OllamaStatus, 'isInstalled' | 'isRunning'>): OllamaState {
  const stopped = isInstalled ? text('settings.localModels.notRunning') : text('settings.localModels.notInstalled');
  return {
    pill: isRunning ? text('common.running') : stopped,
    isRunning,
    // Ollama not found installed may still run, started from outside the PATH: the card offers to install it then too.
    action: !isInstalled ? 'install' : isRunning ? null : 'start',
    hint: isRunning
      ? text('settings.localModels.ollamaAddress')
      : isInstalled
        ? text('settings.localModels.ollamaStopped')
        : text('settings.localModels.ollamaMissing'),
  };
}

// The details of a model on this computer, those Ollama knows: "4B · Q4_K_M · 2.5 GB".
export function describeModelDetails({ parameterSize, quantization, sizeBytes }: OllamaModel): string {
  return [parameterSize, quantization, `${(sizeBytes / BYTES_PER_GIGABYTE).toFixed(1)} GB`].filter(Boolean).join(' · ');
}

// A download of the section, from its start until a download of the same model starts again: it leaves the section
// once cancelled or failed, and stays once done.
export interface Download {
  // Each start, so that what a download does ends in that start only.
  readonly id: number;
  readonly name: string;
  readonly isRunning: boolean;
  // What Ollama does, then the share downloaded once Ollama tells it: "pulling layer · 40%".
  readonly progress: Text | string;
  // The share downloaded, in percent, while the last progress tells it, and null otherwise.
  readonly percent: number | null;
  // The width of the bar, in percent: the last share told, which a progress without a total keeps.
  readonly width: number | null;
}

type Progress = Pick<PullProgress, 'completed' | 'total'> & { readonly status: Text | string };

export function startDownload(id: number, name: string): Download {
  return updateDownload(
    { id, name, isRunning: true, progress: '', percent: null, width: null },
    { status: text('settings.localModels.starting'), completed: null, total: null },
  );
}

export function updateDownload(download: Download, { status, completed, total }: Progress): Download {
  const percent = total ? Math.round(((completed ?? 0) / total) * 100) : null;
  return {
    ...download,
    progress: percent === null ? status : joinTexts([status, `${String(percent)}%`], ' · '),
    percent,
    width: percent ?? download.width,
  };
}

export function finishDownload(download: Download): Download {
  return { ...updateDownload(download, { status: text('settings.localModels.downloaded'), completed: 1, total: 1 }), isRunning: false };
}

// The downloads with a new one at the end, in place of the last download of the same model, which is over.
export function addDownload(downloads: readonly Download[], download: Download): readonly Download[] {
  return [...downloads.filter(({ name }) => name !== download.name), download];
}
