import { AGENT_EVENT_FILE, AGENT_LOCATION_FILE } from '#main/agents/domain/agent-event.ts';
import { SKILL_NAME_PATTERN } from '#main/skills/domain/core-skills.ts';
import { AGENT_ACTIVITY_FILE } from '#shared/agent-activity.ts';
import { FUNCTIONAL_REVIEW_ID } from '#shared/review-report.ts';
import { INVESTIGATION_STATUS_FILE } from './investigation-status.ts';
import { BRANCHES_FILE } from './tracked-branches.ts';

export const DEVAIM_DIR = '.devaim';
export const DEVAIM_EXCLUDE_PATTERN = `/${DEVAIM_DIR}/`;

export const WATCHED_FILES = [
  'issue.md',
  'brief.md',
  'decisions.md',
  'investigation.md',
  INVESTIGATION_STATUS_FILE,
  'dri-status.json',
  BRANCHES_FILE,
  AGENT_EVENT_FILE,
  AGENT_LOCATION_FILE,
  AGENT_ACTIVITY_FILE,
];
const WATCHED_PATTERNS = [new RegExp(`^reviews/${SKILL_NAME_PATTERN}\\.(?:md|activity\\.json)$`), /^confluence\/pages\/\d+\.md$/];
const EDITABLE_FILES = ['investigation.md', `reviews/${FUNCTIONAL_REVIEW_ID}.md`];
const EDITABLE_PATTERNS = [/^confluence\/pages\/\d+\.md$/];

export function isWatchedDevaimFile(relativePath: string): boolean {
  return WATCHED_FILES.includes(relativePath) || WATCHED_PATTERNS.some((pattern) => pattern.test(relativePath));
}

export function assertReadableByUser(relativePath: string): void {
  if (!isWatchedDevaimFile(relativePath)) throw new Error(`The app cannot read ${relativePath}.`);
}

export function assertEditableByUser(relativePath: string): void {
  const isEditable = EDITABLE_FILES.includes(relativePath) || EDITABLE_PATTERNS.some((pattern) => pattern.test(relativePath));
  if (!isEditable) throw new Error(`The app cannot edit ${relativePath}.`);
}
