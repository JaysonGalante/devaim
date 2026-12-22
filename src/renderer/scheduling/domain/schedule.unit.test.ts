import { describe, expect, it } from 'vitest';
import type { Schedule } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { describeSchedule } from './schedule.ts';

const drawIn = (language: Language, schedule: Schedule) => createTextRenderer(language)(describeSchedule(schedule, (date) => `<${date}>`));

describe('describeSchedule', () => {
  it.each<{ schedule: Schedule; english: string; french: string }>([
    { schedule: { kind: 'weekly', days: [1], time: '12:00' }, english: 'Every Monday at 12:00', french: 'Chaque lundi à 12:00' },
    {
      schedule: { kind: 'weekly', days: [0, 4, 1], time: '09:30' },
      english: 'Every Monday, Thursday, Sunday at 09:30',
      french: 'Chaque lundi, jeudi, dimanche à 09:30',
    },
    {
      schedule: { kind: 'weekly', days: [5, 4, 3, 2, 1], time: '18:00' },
      english: 'Every working day at 18:00',
      french: 'Tous les jours ouvrés à 18:00',
    },
    {
      schedule: { kind: 'weekly', days: [2, 3, 4, 5, 6], time: '18:00' },
      english: 'Every Tuesday, Wednesday, Thursday, Friday, Saturday at 18:00',
      french: 'Chaque mardi, mercredi, jeudi, vendredi, samedi à 18:00',
    },
    {
      schedule: { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6], time: '07:15' },
      english: 'Every day at 07:15',
      french: 'Tous les jours à 07:15',
    },
    { schedule: { kind: 'once', at: '2026-12-24T10:15' }, english: 'Once, <2026-12-24T10:15>', french: 'Une fois, <2026-12-24T10:15>' },
  ])('says $english, or $french', ({ schedule, english, french }) => {
    expect({ english: drawIn('en', schedule), french: drawIn('fr', schedule) }).toEqual({ english, french });
  });
});
