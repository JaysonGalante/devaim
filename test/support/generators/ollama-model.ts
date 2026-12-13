import type { OllamaModel } from '../../../src/shared/contract/agents.ts';
import { generateNumber } from './sequence.ts';

export function generateOllamaModel(overrides: Partial<OllamaModel> = {}): OllamaModel {
  return {
    name: `model-${generateNumber()}:7b`,
    sizeBytes: 4_000_000_000,
    parameterSize: '7B',
    quantization: 'Q4_K_M',
    modifiedAt: '2026-12-01T09:00:00.000Z',
    ...overrides,
  };
}
