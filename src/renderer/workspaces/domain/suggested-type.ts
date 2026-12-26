import type { Issue, ProjectType } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';

// The type of project that fits an issue, and why. A title alone fits a free project only, which needs no reason.
export interface TypeSuggestion<Type extends ProjectType = ProjectType> {
  readonly type: Type;
  readonly reason: Text | null;
}

// The types that something in an issue tells.
export type ToldType = Extract<ProjectType, 'bug' | 'feature'>;

// The names, in lower case, that an issue type or a label points to a type of project with. Nothing in an issue tells a
// DRI project.
const TYPES_BY_NAME = new Map<string, ToldType>([
  ['bug', 'bug'],
  ['feature', 'feature'],
  ['enhancement', 'feature'],
]);

// The issue type wins over the labels.
export function suggestType({ source, labels, facts }: Pick<Issue, 'source' | 'labels' | 'facts'>): TypeSuggestion | null {
  if (source === 'none') return { type: 'free', reason: null };
  const issueType = facts?.type ?? '';
  const type = findType(issueType);
  return type ? { type, reason: text('projects.newProject.suggestedFromType', { type: issueType }) } : suggestTypeFromLabels(labels);
}

// None when the labels point to two types.
export function suggestTypeFromLabels(labels: readonly string[]): TypeSuggestion<ToldType> | null {
  const suggestions = labels.flatMap((label) => {
    const type = findType(label);
    return type ? [{ type, reason: text('projects.newProject.suggestedFromLabel', { label }) }] : [];
  });
  return new Set(suggestions.map(({ type }) => type)).size === 1 ? (suggestions[0] ?? null) : null;
}

function findType(name: string): ToldType | undefined {
  return TYPES_BY_NAME.get(name.trim().toLowerCase());
}
