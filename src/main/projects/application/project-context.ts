import path from 'node:path';
import type { Issue } from '../../../shared/contract/issues.ts';
import type { Project } from '../../../shared/contract/projects.ts';
import type { SystemGateway } from '../../shared/infrastructure/system.ts';
import { buildIssueMarkdown } from '../../issues/domain/issue-markdown.ts';
import { buildInvestigationTemplate, buildProjectBrief } from '../domain/project-brief.ts';
import type { DevaimFileStore } from './ports.ts';

const INVESTIGATE_BUG_SKILL_PATH = '.claude/skills/investigate-bug/SKILL.md';

interface ContextDependencies {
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

export function writeProjectBrief({ devaimFiles, system }: ContextDependencies, project: Project): void {
  const hasInvestigateBugSkill = system.fileExists(path.join(project.worktreePath, INVESTIGATE_BUG_SKILL_PATH));
  devaimFiles.write(project, 'brief.md', buildProjectBrief(project, { hasInvestigateBugSkill }));
}
