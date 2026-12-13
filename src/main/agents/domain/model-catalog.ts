import type { ModelInfo } from '../../../shared/contract/agents.ts';

const MODEL_ENTRY = /^(\S+\/\S+)\n(\{[\s\S]*?\n\})$/gm;
const ANSI_ESCAPE = /\u001b\[[0-9;]*m/g;

interface VerboseModel {
  name?: string;
  providerID?: string;
  variants?: Record<string, unknown>;
}

export function parseModelCatalog(output: string): ModelInfo[] {
  return [...output.replace(ANSI_ESCAPE, '').matchAll(MODEL_ENTRY)].map(([, id = '', json = '{}']) => {
    const model = JSON.parse(json) as VerboseModel;
    return {
      id,
      name: model.name ?? id,
      providerId: model.providerID ?? id.split('/')[0] ?? id,
      variants: Object.keys(model.variants ?? {}),
    };
  });
}
