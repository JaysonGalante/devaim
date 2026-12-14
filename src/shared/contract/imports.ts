import type { TranslatableText } from '../errors.ts';
import type { MessageKey } from '../i18n/translate.ts';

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
  label: MessageKey;
  description: MessageKey;
  count: number;
}

export interface ImportScan {
  source: string;
  items: ImportItem[];
}

export interface ImportResult {
  id: ImportItemId;
  label: MessageKey;
  importedCount: number;
  skippedCount: number;
  note: TranslatableText | null;
}
