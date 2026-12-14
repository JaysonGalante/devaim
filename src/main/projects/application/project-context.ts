import { buildIssueMarkdown } from '#main/issues/domain/issue-markdown.ts';
import type { SystemGateway } from '#main/shared/infrastructure/system.ts';
import { type SkillFinderDependencies, findProjectSkills } from '#main/skills/application/find-core-skills.ts';
import type { Issue, Project } from '#shared/contract';
import { buildInvestigationTemplate, buildProjectBrief } from '../domain/project-brief.ts';
import type { DevaimFileStore } from './ports.ts';

interface ContextDependencies extends SkillFinderDependencies {
  devaimFiles: DevaimFileStore;
  system: SystemGateway;
}

export function writeProjectContext(dependencies: ContextDependencies, project: Project, issue: Issue): void {
  writeIssueContext(dependencies, project, issue);
  writeProjectBrief(dependencies, project);
  if (project.type === 'bug' && dependencies.devaimFiles.read(project, 'investigation.md') === null) {
    dependencies.devaimFiles.write(project, 'investigation.md', buildInvestigationTemplate(project));
  }
}

export function writeIssueContext({ devaimFiles }: Pick<ContextDependencies, 'devaimFiles'>, project: Project, issue: Issue): void {
  devaimFiles.write(project, 'issue.md', buildIssueMarkdown(issue));
}

export function writeProjectBrief(dependencies: ContextDependencies, project: Project): void {
  const skills = findProjectSkills(dependencies, project, 'brief').map(({ skill, skillPath }) => ({ name: skill.name, skillPath }));
  dependencies.devaimFiles.write(project, 'brief.md', buildProjectBrief(project, { skills }));
}
