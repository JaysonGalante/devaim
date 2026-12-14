import type { InvestigationFix } from '#renderer/shared/agent-status.ts';

export function buildFixMessage(fix: Pick<InvestigationFix, 'id' | 'title'>): string {
  const title = fix.title ? `"${fix.title}" ` : '';
  return `Implement the fix ${title}(id ${fix.id}) from .devaim/investigation-status.json. First say in a few lines what you will change. Then make the change, with a test that fails without the fix.`;
}
