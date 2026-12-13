import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CLI_CONNECTOR_TEXTS } from '#main/agents/domain/connectors.ts';
import { FEATURED_PROVIDER_TEXTS } from '#main/agents/domain/model-providers.ts';
import { RECOMMENDED_CONNECTORS } from '#main/agents/domain/recommended-connectors.ts';
import { GENERIC_REVIEW_FOCUS, KNOWN_REVIEW_TEXTS } from '#main/agents/domain/reviews.ts';
import { IMPORT_ITEMS } from '#main/migration/domain/claude-import.ts';
import { PROJECT_TYPES } from '#main/projects/domain/project-types.ts';
import fr from './fr.ts';

const SOURCE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const TRANSLATION_CALL = /(?<![\w.])t\(\s*(?:[^()'"]*?\?\s*)?'((?:[^'\\]|\\.)*)'(?:\s*:\s*'((?:[^'\\]|\\.)*)')?/g;
const USER_FACING_TEXT = /(?:UserFacingError|text)\(\s*'((?:[^'\\]|\\.)*)'/g;
const PLACEHOLDER = /\{(\w+)\}/g;
const UNTRANSLATED = new Set(['OpenCode', 'Claude Code', 'CLI', 'Diff']);

describe('French dictionary', () => {
  it('has an entry for every text the app can show', () => {
    const keys = [...listSourceKeys(), ...listDomainLabels()];

    const missingKeys = [...new Set(keys.filter((key) => !(key in fr) && !UNTRANSLATED.has(key)))];

    assert.deepEqual(missingKeys, []);
  });

  it('keeps the placeholders of each text', () => {
    const entries = Object.entries(fr);

    const entriesWithOtherPlaceholders = entries.filter(([key, value]) => listPlaceholders(key) !== listPlaceholders(value));

    assert.deepEqual(entriesWithOtherPlaceholders, []);
  });
});

function listSourceKeys(): string[] {
  return listSourceFiles(SOURCE_DIR).flatMap((file) => {
    const content = fs.readFileSync(file, 'utf8');
    return [...content.matchAll(TRANSLATION_CALL), ...content.matchAll(USER_FACING_TEXT)].flatMap((match) =>
      [match[1], match[2]].filter((key): key is string => Boolean(key)).map((key) => key.replace(/\\'/g, "'")),
    );
  });
}

function listDomainLabels(): string[] {
  return [
    ...Object.values(PROJECT_TYPES).flatMap(({ label, description }) => [label, description]),
    ...Object.values(KNOWN_REVIEW_TEXTS).flatMap(({ label, focus }) => [label, focus]),
    GENERIC_REVIEW_FOCUS,
    ...Object.values(IMPORT_ITEMS).flatMap(({ label, description }) => [label, description]),
    ...RECOMMENDED_CONNECTORS.flatMap(({ name, description }) => [name, description]),
    ...CLI_CONNECTOR_TEXTS,
    ...FEATURED_PROVIDER_TEXTS,
  ];
}

function listSourceFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === 'locales' ? [] : listSourceFiles(entryPath);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [entryPath] : [];
  });
}

function listPlaceholders(value: string): string {
  return [...value.matchAll(PLACEHOLDER)]
    .map((match) => match[1])
    .sort()
    .join(',');
}
