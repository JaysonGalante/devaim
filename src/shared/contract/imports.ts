import type { TranslatableText } from '../errors.ts';

export type ImportItemId =
  | 'memories'
  | 'instructions'
  | 'mcp-servers'
  | 'permissions'
  | 'commands'
  | 'agents'
  | 'plugin-skills'
  | 'agent-defaults';

export interface ImportItem {
  id: ImportItemId;
  label: string;
  description: string;
  count: number;
}

export interface ImportScan {
  source: string;
  items: ImportItem[];
}

export interface ImportResult {
  id: ImportItemId;
  label: string;
  importedCount: number;
  skippedCount: number;
  note: TranslatableText | null;
}
