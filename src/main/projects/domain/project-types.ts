import type { ProjectType, ProjectTypeLabel } from '../../../shared/contract/projects.ts';

export const PROJECT_TYPES: Record<ProjectType, ProjectTypeLabel> = {
  bug: {
    label: 'Bug investigation',
    description: 'Find the root cause, rate how sure the agent is, and list the possible fixes.',
  },
  dri: {
    label: 'DRI project',
    description: 'Own a feature end to end: summary, specs, open questions and Confluence pages.',
  },
  feature: {
    label: 'Feature implementation',
    description: 'Settle the open decisions with the agent, implement, then run the reviews.',
  },
};

export const PROJECT_TYPE_NAMES = Object.keys(PROJECT_TYPES) as ProjectType[];

export function isProjectType(value: unknown): value is ProjectType {
  return PROJECT_TYPE_NAMES.includes(value as ProjectType);
}
