import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { itParam } from '#test-support/it-param.ts';
import { BUILT_IN_SKILLS, SKILL_FILE_NAME } from './core-skills.ts';

const SKILLS_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'skills');
// The words of each skill, all its files together: the agent reads them before it starts, whatever its model.
// A skill may not grow past its budget; lower the budget when a skill gets shorter.
const WORD_BUDGETS: Record<string, number> = {
  'accessibility-check': 1650,
  'dri-fundamentals': 400,
  'feature-fundamentals': 600,
  'fresh-review': 4400,
  'functional-review': 700,
  'investigate-bug': 1200,
  'investigation-fundamentals': 800,
  'ui-regression-hunt': 950,
};
// The Agent Skills format, which OpenCode, Claude Code and other agents read: https://agentskills.io/specification
const FRONT_MATTER = /^---\n([\s\S]*?)\n---\n/;
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_NAME_LENGTH = 64;
const MAX_DESCRIPTION_LENGTH = 1024;
const INTERNAL_NAME = /360|snowflake|datadog|mongo|retool|zendesk|\bhoop\b|\bdm2\b|#\d{3,}/i;
// What only one agent or one setup understands. A shipped skill names what it needs instead, such as "the browser
// tool that you have", and says what to do without it.
const TOOL_SPECIFIC = [
  { what: 'a tool name of one MCP client', pattern: /mcp__\w+|\b(?:playwright|chrome_devtools)_\w+/i },
  { what: 'a command of one agent', pattern: /\b(?:claude|opencode) (?:mcp|plugin|run|auth)\b/i },
  { what: 'a slash command', pattern: /(?:^|[\s`(])\/[a-z][\w-]*(?::[\w-]+)?(?=[\s`).,]|$)/m },
  { what: 'a variable of one agent', pattern: /\$ARGUMENTS\b|\$\{?CLAUDE_\w+/ },
  { what: 'a tool or keyword of one agent', pattern: /\b(?:todowrite|askuserquestion|subagent_type|ultrathink|task tool)\b/i },
];

const shippedSkills = fs
  .readdirSync(SKILLS_DIRECTORY, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map(({ name }) => ({ name, budget: WORD_BUDGETS[name] ?? 0 }));

function readSkillFiles(name: string): Array<{ file: string; content: string }> {
  const skillDirectory = path.join(SKILLS_DIRECTORY, name);
  return fs
    .readdirSync(skillDirectory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const filePath = path.join(entry.parentPath, entry.name);
      return { file: path.relative(skillDirectory, filePath), content: fs.readFileSync(filePath, 'utf8') };
    });
}

function readSkillFile(name: string): string {
  return fs.readFileSync(path.join(SKILLS_DIRECTORY, name, SKILL_FILE_NAME), 'utf8');
}

describe('the skills of devaim', () => {
  it('gives a word budget to each skill it ships, and to no other', () => {
    assert.deepEqual(shippedSkills.map(({ name }) => name).sort(), Object.keys(WORD_BUDGETS).sort());
  });

  it('ships every built-in skill, so that a project without its own copy still finds it', () => {
    assert.deepEqual(shippedSkills.map(({ name }) => name).sort(), [...new Set(BUILT_IN_SKILLS.map(({ name }) => name))].sort());
  });

  itParam(
    'ships ${value.name} in the Agent Skills format, named after its folder, with a name and a description only',
    shippedSkills,
    ({ name }) => {
      const [, frontMatter = ''] = FRONT_MATTER.exec(readSkillFile(name)) ?? [];
      const fields = Object.fromEntries(
        frontMatter.split('\n').map((line) => [line.split(':')[0], line.slice(line.indexOf(':') + 1).trim()]),
      );
      const { name: frontMatterName = '', description = '' } = fields;

      assert.deepEqual(
        {
          keys: Object.keys(fields),
          name: frontMatterName,
          isNameValid: SKILL_NAME.test(frontMatterName) && frontMatterName.length <= MAX_NAME_LENGTH,
          isDescriptionValid: description.length > 0 && description.length <= MAX_DESCRIPTION_LENGTH,
        },
        { keys: ['name', 'description'], name, isNameValid: true, isDescriptionValid: true },
      );
    },
  );

  itParam('ships ${value.name} with no internal name in any of its files', shippedSkills, ({ name }) => {
    const internalNames = readSkillFiles(name).flatMap(({ file, content }) => {
      const internalName = INTERNAL_NAME.exec(content)?.[0];
      return internalName ? [`${file}: ${internalName}`] : [];
    });

    assert.deepEqual(internalNames, []);
  });

  itParam('ships ${value.name} with nothing that only one agent understands', shippedSkills, ({ name }) => {
    const toolSpecificTexts = readSkillFiles(name).flatMap(({ file, content }) =>
      TOOL_SPECIFIC.flatMap(({ what, pattern }) => {
        const match = pattern.exec(content)?.[0];
        return match ? [`${file}: ${what}, ${match.trim()}`] : [];
      }),
    );

    assert.deepEqual(toolSpecificTexts, []);
  });

  itParam('ships ${value.name} with each of its other files named in its SKILL.md', shippedSkills, ({ name }) => {
    const skillFile = readSkillFile(name);

    const unnamedFiles = readSkillFiles(name)
      .map(({ file }) => file)
      .filter((file) => file !== SKILL_FILE_NAME && !skillFile.includes(path.basename(file)));

    assert.deepEqual(unnamedFiles, []);
  });

  itParam('ships ${value.name} within its budget of ${value.budget} words', shippedSkills, ({ name, budget }) => {
    const wordCount = readSkillFiles(name).reduce((count, { content }) => count + content.split(/\s+/).filter(Boolean).length, 0);

    assert.ok(wordCount <= budget, `${name} has ${wordCount} words, over its budget of ${budget}.`);
  });
});
