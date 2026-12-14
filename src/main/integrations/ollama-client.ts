import type { LocalModelGateway } from '#main/agents/application/ports.ts';
import { isCommandInstalled } from '#main/shared/infrastructure/system.ts';
import type { OllamaModel } from '#shared/contract';

export const OLLAMA_URL = 'http://127.0.0.1:11434';
const STATUS_TIMEOUT_MS = 1500;

interface OllamaTag {
  name: string;
  size: number;
  modified_at: string;
  details?: { parameter_size?: string; quantization_level?: string };
}

interface OllamaPullEvent {
  status: string;
  completed?: number;
  total?: number;
  error?: string;
}

export function createOllamaClient({ baseUrl = OLLAMA_URL }: { baseUrl?: string } = {}): LocalModelGateway {
  const pullControllers = new Map<string, AbortController>();

  return {
    baseUrl,
    isInstalled: () => isCommandInstalled('ollama'),

    async isRunning() {
      try {
        return (await fetch(`${baseUrl}/api/version`, { signal: AbortSignal.timeout(STATUS_TIMEOUT_MS) })).ok;
      } catch {
        return false;
      }
    },

    async listModels(): Promise<OllamaModel[]> {
      const { models } = (await (await fetch(`${baseUrl}/api/tags`)).json()) as { models: OllamaTag[] };
      return models.map((model) => ({
        name: model.name,
        sizeBytes: model.size,
        parameterSize: model.details?.parameter_size ?? null,
        quantization: model.details?.quantization_level ?? null,
        modifiedAt: model.modified_at,
      }));
    },

    async pull(name, onProgress) {
      const controller = new AbortController();
      pullControllers.set(name, controller);
      try {
        const response = await fetch(`${baseUrl}/api/pull`, {
          method: 'POST',
          body: JSON.stringify({ model: name, stream: true }),
          signal: controller.signal,
        });
        if (!response.ok || !response.body) throw new Error(`Ollama answered ${response.status}: ${await response.text()}`);
        await readJsonLines<OllamaPullEvent>(response.body, (event) => {
          if (event.error) throw new Error(event.error);
          onProgress({ name, status: event.status, completed: event.completed ?? null, total: event.total ?? null });
        });
        return 'downloaded';
      } catch (error) {
        if (controller.signal.aborted) return 'cancelled';
        throw error;
      } finally {
        pullControllers.delete(name);
      }
    },

    cancelPull: (name) => pullControllers.get(name)?.abort(),

    async deleteModel(name) {
      const response = await fetch(`${baseUrl}/api/delete`, { method: 'DELETE', body: JSON.stringify({ model: name }) });
      if (!response.ok) throw new Error(`Ollama answered ${response.status}: ${await response.text()}`);
    },

    listPullingModels: () => [...pullControllers.keys()],
  };
}

async function readJsonLines<Event>(body: ReadableStream<Uint8Array>, onEvent: (event: Event) => void): Promise<void> {
  const decoder = new TextDecoder();
  let pending = '';
  for await (const chunk of body) {
    pending += decoder.decode(chunk, { stream: true });
    const lines = pending.split('\n');
    pending = lines.pop() ?? '';
    for (const line of lines.filter(Boolean)) onEvent(JSON.parse(line) as Event);
  }
  pending += decoder.decode();
  if (pending.trim()) onEvent(JSON.parse(pending) as Event);
}
