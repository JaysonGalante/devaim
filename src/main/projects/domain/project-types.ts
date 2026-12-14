import type { ProjectType, ProjectTypeLabel } from '#shared/contract';

export const PROJECT_TYPES: Record<ProjectType, ProjectTypeLabel> = {
  bug: { label: 'domain.projectTypes.bug.label', description: 'domain.projectTypes.bug.description' },
  dri: { label: 'domain.projectTypes.dri.label', description: 'domain.projectTypes.dri.description' },
  feature: { label: 'domain.projectTypes.feature.label', description: 'domain.projectTypes.feature.description' },
  free: { label: 'domain.projectTypes.free.label', description: 'domain.projectTypes.free.description' },
};

export const PROJECT_TYPE_NAMES = Object.keys(PROJECT_TYPES) as ProjectType[];

export function isProjectType(value: unknown): value is ProjectType {
  return PROJECT_TYPE_NAMES.includes(value as ProjectType);
}
