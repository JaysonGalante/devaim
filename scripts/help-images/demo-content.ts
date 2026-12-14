import type { Language } from '#shared/i18n/translate.ts';

interface DemoContent {
  investigationStatus: object;
  investigationMarkdown: string;
  driStatus: object;
  decisionsMarkdown: string;
  scheduledTaskName: string;
  scheduledTaskPrompt: string;
  folders: { squad: string; bugs: string; specs: string };
  freeProjectTitle: string;
}

const UPDATED_AT = '2026-12-13T10:42:00.000Z';

export const DEMO_CONTENT: Record<Language, DemoContent> = {
  en: {
    investigationStatus: {
      status: 'done',
      confidence: 82,
      confidenceReason: 'Reproduced with a 600-row CSV. The limit check reads the wrong counter.',
      rootCause:
        'The CSV import compares the limit with the users of the current batch only, not with the users already invited this month.',
      fixes: [
        {
          id: 'count-monthly-invites',
          title: 'Count the users invited this month',
          summary: 'Load the monthly count before the import, then add the batch size before comparing with the limit.',
          effort: 'S',
          risk: 'low',
        },
        {
          id: 'check-each-batch',
          title: 'Check the limit for each batch',
          summary: 'Stop the import at the first batch over the limit and list the rows left out.',
          effort: 'M',
          risk: 'medium',
        },
      ],
      updatedAt: UPDATED_AT,
    },
    investigationMarkdown: [
      '# CSV invite ignores the new users limit',
      '',
      '## Summary',
      '',
      'Inviting 600 users from a CSV passes the limit of 500 new users per month.',
      '',
      '## Steps to reproduce',
      '',
      '1. Set the new users limit to 500.',
      '2. Import a CSV with 600 rows.',
      '3. All 600 users get an invitation.',
      '',
      '## Root cause',
      '',
      '`inviteUsers` compares the limit with the rows of the current batch only.',
      '',
      '## Possible fixes',
      '',
      '- Count the users invited this month before the import.',
      '- Check the limit for each batch.',
      '',
    ].join('\n'),
    driStatus: {
      summary:
        'Managers send a reminder to the late learners of their team, from the team list. A reminder is an email and an in-app notification.',
      specs: [
        { title: 'Who can send a reminder', status: 'filled', source: 'Rights' },
        { title: 'Reminder email', status: 'partial', source: 'Spec: learner reminders' },
        { title: 'Rate limit', status: 'missing', source: 'Rate limit' },
      ],
      questions: [
        { question: 'How many reminders can a manager send per learner and per week?', owner: 'Product', status: 'open', answer: '' },
        {
          question: 'Do deputies have the same right as managers?',
          owner: 'Legal',
          status: 'answered',
          answer: 'Yes, deputies act as managers.',
        },
      ],
      updatedAt: UPDATED_AT,
    },
    decisionsMarkdown: [
      '# Decisions',
      '',
      '## Who can unlock steps in bulk?',
      '',
      'Admins and path authors. Managers keep the step-by-step unlock.',
      '',
      '## What happens to steps already completed?',
      '',
      'They stay completed. The bulk unlock only changes locked steps.',
      '',
    ].join('\n'),
    scheduledTaskName: 'Monday release',
    scheduledTaskPrompt: 'List the feature flags to turn on for this week release, then wait for my go.',
    folders: { squad: 'Paths squad', bugs: 'Bugs', specs: 'Specs' },
    freeProjectTitle: 'Spike on the cache of the path stats',
  },
  fr: {
    investigationStatus: {
      status: 'done',
      confidence: 82,
      confidenceReason: 'Reproduit avec un CSV de 600 lignes. La vérification de la limite lit le mauvais compteur.',
      rootCause: "L'import CSV compare la limite aux utilisateurs du lot en cours seulement, pas aux utilisateurs déjà invités ce mois-ci.",
      fixes: [
        {
          id: 'count-monthly-invites',
          title: 'Compter les utilisateurs invités ce mois-ci',
          summary: "Charger le total du mois avant l'import, puis ajouter la taille du lot avant de comparer à la limite.",
          effort: 'S',
          risk: 'low',
        },
        {
          id: 'check-each-batch',
          title: 'Vérifier la limite à chaque lot',
          summary: "Arrêter l'import au premier lot qui dépasse la limite et lister les lignes écartées.",
          effort: 'M',
          risk: 'medium',
        },
      ],
      updatedAt: UPDATED_AT,
    },
    investigationMarkdown: [
      "# L'invitation par CSV ignore la limite de nouveaux utilisateurs",
      '',
      '## Résumé',
      '',
      'Inviter 600 utilisateurs depuis un CSV dépasse la limite de 500 nouveaux utilisateurs par mois.',
      '',
      '## Étapes pour reproduire',
      '',
      '1. Régler la limite de nouveaux utilisateurs à 500.',
      '2. Importer un CSV de 600 lignes.',
      '3. Les 600 utilisateurs reçoivent une invitation.',
      '',
      '## Cause',
      '',
      '`inviteUsers` compare la limite aux lignes du lot en cours seulement.',
      '',
      '## Corrections possibles',
      '',
      "- Compter les utilisateurs invités ce mois-ci avant l'import.",
      '- Vérifier la limite à chaque lot.',
      '',
    ].join('\n'),
    driStatus: {
      summary:
        "Les managers envoient une relance aux apprenants en retard de leur équipe, depuis la liste de l'équipe. Une relance est un e-mail et une notification dans l'application.",
      specs: [
        { title: 'Qui peut envoyer une relance', status: 'filled', source: 'Droits' },
        { title: 'E-mail de relance', status: 'partial', source: 'Spec : relances des apprenants' },
        { title: "Limite d'envoi", status: 'missing', source: "Limite d'envoi" },
      ],
      questions: [
        {
          question: 'Combien de relances un manager peut-il envoyer par apprenant et par semaine ?',
          owner: 'Produit',
          status: 'open',
          answer: '',
        },
        {
          question: 'Les suppléants ont-ils le même droit que les managers ?',
          owner: 'Juridique',
          status: 'answered',
          answer: 'Oui, les suppléants agissent comme les managers.',
        },
      ],
      updatedAt: UPDATED_AT,
    },
    decisionsMarkdown: [
      '# Décisions',
      '',
      '## Qui peut débloquer des étapes en masse ?',
      '',
      'Les admins et les auteurs du chemin. Les managers gardent le déblocage étape par étape.',
      '',
      '## Que deviennent les étapes déjà terminées ?',
      '',
      'Elles restent terminées. Le déblocage en masse ne change que les étapes verrouillées.',
      '',
    ].join('\n'),
    scheduledTaskName: 'Release du lundi',
    scheduledTaskPrompt: 'Liste les feature flags à activer pour la release de la semaine, puis attends mon feu vert.',
    folders: { squad: 'Squad Paths', bugs: 'Bugs', specs: 'Specs' },
    freeProjectTitle: 'Explorer le cache des statistiques de parcours',
  },
};
