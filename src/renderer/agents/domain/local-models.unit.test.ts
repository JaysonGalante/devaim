import { describe, expect, it } from 'vitest';
import { joinTexts, text } from '#shared/i18n/text.ts';
import { generateOllamaModel } from '#test-support/generators/ollama-model.ts';
import { addDownload, describeModelDetails, describeOllama, finishDownload, startDownload, updateDownload } from './local-models.ts';

describe('describeOllama', () => {
  it.each([
    {
      label: 'running',
      status: { isInstalled: true, isRunning: true },
      state: { pill: text('common.running'), isRunning: true, action: null, hint: text('settings.localModels.ollamaAddress') },
    },
    {
      label: 'installed, not running',
      status: { isInstalled: true, isRunning: false },
      state: {
        pill: text('settings.localModels.notRunning'),
        isRunning: false,
        action: 'start',
        hint: text('settings.localModels.ollamaStopped'),
      },
    },
    {
      label: 'not installed',
      status: { isInstalled: false, isRunning: false },
      state: {
        pill: text('settings.localModels.notInstalled'),
        isRunning: false,
        action: 'install',
        hint: text('settings.localModels.ollamaMissing'),
      },
    },
    {
      label: 'running though not found installed, as when started from outside the PATH',
      status: { isInstalled: false, isRunning: true },
      state: { pill: text('common.running'), isRunning: true, action: 'install', hint: text('settings.localModels.ollamaAddress') },
    },
  ])('says Ollama is $label, and offers what to run', ({ status, state }) => {
    expect(describeOllama(status)).toEqual(state);
  });
});

describe('describeModelDetails', () => {
  it.each([
    {
      label: 'every detail',
      model: { parameterSize: '4B', quantization: 'Q4_K_M', sizeBytes: 2_500_000_000 },
      details: '4B · Q4_K_M · 2.5 GB',
    },
    { label: 'the size alone', model: { parameterSize: null, quantization: null, sizeBytes: 2_019_000_000 }, details: '2.0 GB' },
    {
      label: 'no quantization',
      model: { parameterSize: '30.5B', quantization: null, sizeBytes: 18_560_000_000 },
      details: '30.5B · 18.6 GB',
    },
    { label: 'empty details', model: { parameterSize: '', quantization: 'Q8_0', sizeBytes: 49_000_000 }, details: 'Q8_0 · 0.0 GB' },
  ])('gives $label Ollama knows, the size in gigabytes with one decimal', ({ model, details }) => {
    expect(describeModelDetails(generateOllamaModel(model))).toBe(details);
  });
});

describe('the downloads', () => {
  it('starts a download with no share yet', () => {
    expect(startDownload(1, 'qwen3:4b')).toEqual({
      id: 1,
      name: 'qwen3:4b',
      isRunning: true,
      progress: text('settings.localModels.starting'),
      percent: null,
      width: null,
    });
  });

  it.each([
    {
      label: 'a share',
      progress: { status: 'pulling layer', completed: 2, total: 5 },
      shown: joinTexts(['pulling layer', '40%'], ' · '),
      percent: 40,
    },
    {
      label: 'a share rounded down',
      progress: { status: 'pulling layer', completed: 1, total: 3 },
      shown: joinTexts(['pulling layer', '33%'], ' · '),
      percent: 33,
    },
    {
      label: 'a share rounded up',
      progress: { status: 'pulling layer', completed: 2, total: 3 },
      shown: joinTexts(['pulling layer', '67%'], ' · '),
      percent: 67,
    },
    {
      label: 'no share yet',
      progress: { status: 'pulling layer', completed: null, total: 5 },
      shown: joinTexts(['pulling layer', '0%'], ' · '),
      percent: 0,
    },
    {
      label: 'no total',
      progress: { status: 'verifying sha256 digest', completed: null, total: null },
      shown: 'verifying sha256 digest',
      percent: null,
    },
    { label: 'a total of 0', progress: { status: 'writing manifest', completed: 0, total: 0 }, shown: 'writing manifest', percent: null },
  ])('shows what Ollama does, and the share once Ollama tells it: $label', ({ progress, shown, percent }) => {
    const download = updateDownload(startDownload(1, 'qwen3:4b'), progress);

    expect({ progress: download.progress, percent: download.percent }).toEqual({ progress: shown, percent });
  });

  it('keeps the width of the last share told while a progress tells none', () => {
    const halfway = updateDownload(startDownload(1, 'qwen3:4b'), { status: 'pulling layer', completed: 1, total: 2 });

    const verifying = updateDownload(halfway, { status: 'verifying sha256 digest', completed: null, total: null });

    expect({ halfway: halfway.width, verifying: verifying.width, percent: verifying.percent }).toEqual({
      halfway: 50,
      verifying: 50,
      percent: null,
    });
  });

  it('finishes a download as downloaded, full, and no longer running', () => {
    const halfway = updateDownload(startDownload(3, 'qwen3:4b'), { status: 'pulling layer', completed: 1, total: 2 });

    expect(finishDownload(halfway)).toEqual({
      id: 3,
      name: 'qwen3:4b',
      isRunning: false,
      progress: joinTexts([text('settings.localModels.downloaded'), '100%'], ' · '),
      percent: 100,
      width: 100,
    });
  });

  it('adds a download at the end, in place of the last download of the same model', () => {
    const done = finishDownload(startDownload(1, 'qwen3:4b'));
    const other = startDownload(2, 'llama3.2:3b');
    const again = startDownload(3, 'qwen3:4b');

    expect(addDownload(addDownload(addDownload([], done), other), again)).toEqual([other, again]);
  });
});
