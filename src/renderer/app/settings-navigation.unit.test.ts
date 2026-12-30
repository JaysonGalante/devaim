import { describe, expect, it } from 'vitest';
import {
  SETTINGS_GROUPS,
  SETTINGS_SECTION_IDS,
  defaultSectionForGroup,
  findSettingsGroup,
  resolveSettingsSection,
} from './settings-navigation.ts';

describe('settings-navigation', () => {
  it('resolves known section ids and falls back to providers for null or unknown ids', () => {
    expect({
      known: SETTINGS_SECTION_IDS.map((id) => resolveSettingsSection(id)),
      empty: resolveSettingsSection(null),
      unknown: resolveSettingsSection('usage'),
    }).toEqual({
      known: [...SETTINGS_SECTION_IDS],
      empty: 'providers',
      unknown: 'providers',
    });
  });

  it('maps every canonical section id to one of the 7 sidebar groups, and pins only About to the bottom', () => {
    const groupIds = new Set(SETTINGS_GROUPS.map((group) => group.id));

    expect({
      groupsCount: SETTINGS_GROUPS.length,
      pinnedBottom: SETTINGS_GROUPS.filter((group) => group.isPinnedBottom).map((group) => group.id),
      allMappedToKnownGroup: SETTINGS_SECTION_IDS.every((id) => groupIds.has(findSettingsGroup(id))),
      defaultsRoundTrip: SETTINGS_GROUPS.every((group) => findSettingsGroup(defaultSectionForGroup(group.id)) === group.id),
    }).toEqual({
      groupsCount: 7,
      pinnedBottom: ['about'],
      allMappedToKnownGroup: true,
      defaultsRoundTrip: true,
    });
  });
});
