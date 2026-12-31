import type { Project } from '#shared/contract';
import { FEATURE_PLAN_FILE } from '#shared/feature-plan.ts';
import { renderEnglish } from '#shared/i18n/render-text.ts';
import { text } from '#shared/i18n/text.ts';
import { buildDevaimFilePath } from './devaim-files.ts';
import { PROJECT_TYPES } from './project-types.ts';

export const AGENT_FIRST_PROMPT = 'Read .devaim/brief.md and follow it.';

// What the agent reads when the user answers "Shall we start?" with words of their own, in a conversation where it has not read the brief.
export function buildFirstMessage(writtenText: string, briefPath = '.devaim/brief.md'): string {
  return [
    `Read ${briefPath} first: it says what this project is about. devaim asked me "Shall we start?", and here is my answer.`,
    'If it says yes, follow the brief. Otherwise, do only what it says:',
    '',
    writtenText,
  ].join('\n');
}

export interface BriefSkill {
  name: string;
  skillPath: string | null;
}

export function buildProjectBrief(project: Project, { skills }: { skills: BriefSkill[] }): string {
  const hasIssue = project.issue.source !== 'none';
  const header = [
    `# Brief: ${renderEnglish(text(PROJECT_TYPES[project.type].label))}`,
    '',
    ...(hasIssue ? [`Issue: ${project.issue.url}`] : []),
    `Title: ${project.issue.title}`,
    `Branch: ${project.branch}`,
    ...(hasIssue ? ['', 'The issue and its comments are in `.devaim/issue.md`.'] : []),
  ];
  const body = {
    bug: () => [...buildBugBrief(skills), ...buildSkillsSection(skills)],
    dri: () => [...buildDriBrief(project), ...buildSkillsSection(skills)],
    feature: () => [...buildFeatureBrief(project), ...buildSkillsSection(skills)],
    free: () => [...buildFreeBrief(hasIssue), ...buildSkillsSection(skills)],
  }[project.type]();
  return `${[...header, '', ...body].join('\n')}\n`;
}

export function buildInvestigationTemplate(project: Project): string {
  return [
    `# Investigation: ${project.issue.title}`,
    '',
    `Issue: ${project.issue.url}`,
    ...['Summary', 'Reproduction', 'Root cause', 'Possible fixes', 'Open questions'].flatMap((section) => ['', `## ${section}`]),
    '',
  ].join('\n');
}

function buildBugBrief(skills: BriefSkill[]): string[] {
  return [
    '## What to do',
    '',
    skills.some(({ skillPath }) => skillPath !== null)
      ? '1. Investigate the bug with the method of the skills listed under Skills, but skip the steps that post: do not post anything on GitHub or Trello. I review everything first.'
      : '1. Investigate the bug. Do not post anything on GitHub or Trello: I review everything first.',
    '2. Write the report in `.devaim/investigation.md`. I edit this file too: read it again before each change, and keep my edits.',
    '3. After each step, update `.devaim/investigation-status.json`. The devaim dashboard shows it. When the investigation is complete, set `status` to `done`: devaim notifies me.',
    '4. Do not change any code until I pick a fix.',
    '',
    ...buildStatusFileSection({
      status: 'investigating',
      confidence: 40,
      confidenceReason: 'Why you are this sure, in one sentence.',
      rootCause: 'The current root-cause hypothesis, in one or two sentences.',
      fixes: [
        {
          id: 'short-kebab-case-id',
          title: 'Short title',
          summary: 'What the fix changes, and why it solves the bug.',
          details:
            '## Files to change\n\n- `path/to/file.ts`: what changes.\n\n## Steps\n\n1. The first step.\n\n## Tests\n\n- The test that fails without the fix.\n\n## Trade-offs\n\n- What the fix costs or leaves out.',
          effort: 'S',
          risk: 'low',
        },
      ],
      updatedAt: '2026-01-31T12:00:00Z',
    }),
    '- `confidence`: from 0 to 100, how sure you are of the root cause.',
    '- `effort`: `S`, `M` or `L`. `risk`: `low`, `medium` or `high`.',
    '- `details`: fill it for each fix, in Markdown: the files to change, the steps, the tests and the trade-offs. I read it before I pick a fix.',
    '- Write the whole file each time, as valid JSON.',
  ];
}

function buildDriBrief(project: Project): string[] {
  const hasConfluencePages = Boolean(project.confluencePageId);
  return [
    '## What to do',
    '',
    'I am the DRI of this feature. Help me own it end to end.',
    '',
    `1. Read the issue${hasConfluencePages ? ' and the Confluence pages' : ''}. Then write a short summary of the feature.`,
    '2. List the spec items, and say for each one if it is filled, partial or missing.',
    '3. List the questions that are still open, and who can answer each one.',
    '4. After each step, update `.devaim/dri-status.json`. The devaim dashboard shows it.',
    '5. Do not change any code until I approve a plan. Do not post anything on GitHub, Trello or Confluence.',
    ...(hasConfluencePages
      ? [
          '',
          '## Confluence pages',
          '',
          'The Confluence pages of the project are copied in `.devaim/confluence/pages/`. Start with `.devaim/confluence/index.md`.',
          'When I ask, edit the copied pages in `.devaim/confluence/pages/`. Never edit `index.md`, `tree.json` or the `synced/` folder.',
          'Save the images of a page as PNG, JPEG, GIF or WebP in `.devaim/confluence/media/<page id>/`. Link them as `../media/<page id>/<file name>`: my push sends them.',
          'devaim never pushes a page by itself: I push each page to Confluence from the dashboard.',
        ]
      : []),
    '',
    ...buildStatusFileSection({
      summary: 'What the feature does and for whom, in 2 to 4 sentences.',
      specs: [{ title: 'Spec item', status: 'filled', source: 'Where it is specified: a page title or a link' }],
      questions: [{ question: 'The open question', owner: 'Who can answer it', status: 'open', answer: '' }],
      updatedAt: '2026-01-31T12:00:00Z',
    }),
    '- Spec `status`: `filled`, `partial` or `missing`.',
    '- Question `status`: `open` or `answered`. Fill `answer` when it is answered.',
    '- Write the whole file each time, as valid JSON.',
  ];
}

export function buildFeaturePlanInstructions(project: Project): [string, string, string, string] {
  const planPath = JSON.stringify(buildDevaimFilePath(project, FEATURE_PLAN_FILE));
  return [
    `When preparing an implementation plan, write it in the primary worktree, at ${planPath}: scope, files, commits, tests, and the PR split (one PR per independent part, stacked when one needs another).`,
    'Ask me to review the plan in the Agent tab. Wait for the **Approve and implement** request before editing code. Implement its approved revision in small commits.',
    'If the plan needs a material change, update that same file even when working in another worktree. Wait for approval of the new revision before doing the affected work.',
    'Keep the plan file unchanged while implementing that revision. devaim records approval and implementation; use `todo`, if available, for your own work steps.',
  ];
}

function buildFeatureBrief(project: Project): string[] {
  const [save, approve, revise, track] = buildFeaturePlanInstructions(project);
  return [
    '## What to do',
    '',
    '1. Read the issue and the code it touches.',
    '2. If the issue leaves decisions open (scope, behaviour, edge cases, data model, wordings, rollout), grill me before you plan:',
    '   ask me one question at a time, give your recommended answer with each question, and go on until we agree.',
    '   If nothing is open, say so and skip this step.',
    '3. Write each decision and its reason in `.devaim/decisions.md`.',
    `4. ${save}`,
    `5. ${approve}`,
    `   ${revise}`,
    `   ${track}`,
    '6. Do not post anything on GitHub or Trello.',
  ];
}

function buildFreeBrief(hasIssue: boolean): string[] {
  return [
    '## What to do',
    '',
    'This project has no fixed method: I tell you what I want.',
    '',
    hasIssue ? '1. Read the issue in `.devaim/issue.md`, then the code it touches.' : '1. Read the code that the title is about.',
    '2. Before you change anything, ask me what I want. Ask one question at a time.',
    '3. Then do what I ask. When you change code, follow the repository conventions.',
    '4. Do not post anything on GitHub or Trello.',
  ];
}

function buildSkillsSection(skills: BriefSkill[]): string[] {
  if (skills.length === 0) return [];
  return [
    '',
    '## Skills',
    '',
    'Read each skill before you start, and follow its method:',
    '',
    ...skills.map(({ name, skillPath }) =>
      skillPath ? `- \`${name}\`: \`${skillPath}\`` : `- \`${name}\`: not found on this machine. Do without it.`,
    ),
  ];
}

function buildStatusFileSection(example: unknown): string[] {
  return ['## Status file', '', '```json', JSON.stringify(example, null, 2), '```', ''];
}
