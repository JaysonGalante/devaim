// The numbered markers of the annotated screenshots of the help. The English and French screenshots show the same
// window. So a marker has one place, in percent of the image from its top-left corner, and a note per language.
// A marker sits on the corner of a box, or at the end that stays put when the words are longer in French.
// When the French window wraps a text on more lines and moves a part, `at` gives the place in that language.
// A note writes the name of a button in bold, **like this**, with the exact words of the app.
// annotations.unit.test.ts checks each image and each marker.
import type { Language } from './scripts/content-map.ts';

export interface Marker {
  x: number;
  y: number;
  note: Record<Language, string>;
  at?: Partial<Record<Language, { x: number; y: number }>>;
}

export const ANNOTATIONS: Record<string, Marker[]> = {
  'bug-dashboard': [
    {
      x: 16.3,
      y: 11.4,
      note: {
        en: 'Your projects and folders. The color of the dot is the kind of project.',
        fr: 'Vos projets et vos dossiers. La couleur du point indique le type de projet.',
      },
    },
    {
      x: 51,
      y: 5.5,
      at: { fr: { x: 53.5, y: 5.5 } },
      note: {
        en: 'The kind of project, its issue, the branch of its worktree, and **Open folder**.',
        fr: 'Le type de projet, son ticket, la branche de son worktree, et **Ouvrir le dossier**.',
      },
    },
    {
      x: 66.2,
      y: 3.6,
      at: { fr: { x: 64.5, y: 3.6 } },
      note: {
        en: 'The model, the effort and the **Auto mode** of the agent of this project.',
        fr: 'Le modèle, l’effort et le **Mode auto** de l’agent de ce projet.',
      },
    },
    {
      x: 46,
      y: 10,
      note: {
        en: 'The documents of the project: here the dashboard, the investigation, the issue and the changes.',
        fr: 'Les documents du projet : ici le tableau de bord, l’investigation, le ticket et les modifications.',
      },
    },
    {
      x: 38,
      y: 16,
      note: {
        en: 'How sure the agent is of the root cause, from 0 to 100 %, with its reason.',
        fr: 'La confiance de l’agent dans la cause racine, de 0 à 100 %, avec sa raison.',
      },
    },
    {
      x: 56,
      y: 50.2,
      at: { fr: { x: 56, y: 52.2 } },
      note: {
        en: '**Implement this fix** sends the fix to the agent, which first says what it will change.',
        fr: '**Implémenter ce correctif** envoie le correctif à l’agent, qui dit d’abord ce qu’il va changer.',
      },
    },
    {
      x: 57,
      y: 72.5,
      at: { fr: { x: 57, y: 74.5 } },
      note: {
        en: 'The connectors the agent can use. Turn off the ones it must not use.',
        fr: 'Les connecteurs que l’agent peut utiliser. Désactivez ceux qu’il ne doit pas utiliser.',
      },
    },
    {
      x: 90,
      y: 17,
      note: {
        en: 'Your conversation with the agent of the project. **Shell** opens a shell in the worktree.',
        fr: 'Votre conversation avec l’agent du projet. **Shell** ouvre un shell dans le worktree.',
      },
    },
  ],
  'dri-dashboard': [
    {
      x: 57,
      y: 18.4,
      note: {
        en: 'What the feature does, and for whom.',
        fr: 'Ce que fait la fonctionnalité, et pour qui.',
      },
    },
    {
      x: 37.2,
      y: 33.6,
      note: {
        en: 'Each spec item: filled, partial or missing, with where it is specified.',
        fr: 'Chaque point de spécification : rempli, partiel ou manquant, avec l’endroit où il est spécifié.',
      },
    },
    {
      x: 57,
      y: 33.6,
      note: {
        en: 'The questions left to answer, and who can answer each one. The answered ones are folded below.',
        fr: 'Les questions encore ouvertes, et qui peut répondre à chacune. Celles qui ont une réponse sont repliées dessous.',
      },
    },
    {
      x: 36,
      y: 59.7,
      note: {
        en: '**Sync now** copies the root Confluence page and its subpages, so the agent can read them.',
        fr: '**Synchroniser** copie la page Confluence racine et ses sous-pages, pour que l’agent puisse les lire.',
      },
    },
    {
      x: 58.6,
      y: 68.7,
      note: {
        en: 'Edit a copied page. **Push to Confluence** publishes it, only after you confirm.',
        fr: 'Modifiez une page copiée. **Envoyer vers Confluence** la publie, seulement après votre confirmation.',
      },
    },
  ],
  'new-project': [
    {
      x: 96.7,
      y: 11.4,
      note: {
        en: 'The link of a GitHub issue or a Trello card, a number such as #12345, or a title.',
        fr: 'Le lien d’un ticket GitHub ou d’une carte Trello, un numéro comme #12345, ou un titre.',
      },
    },
    {
      x: 3.3,
      y: 26,
      note: {
        en: 'The issues and the cards assigned to you. Click one to pick it.',
        fr: 'Les tickets et les cartes qui vous sont assignés. Cliquez sur l’un d’eux pour le choisir.',
      },
    },
    {
      x: 96.7,
      y: 23.9,
      note: {
        en: 'The kind of project that the labels suggest.',
        fr: 'Le type de projet que les labels suggèrent.',
      },
    },
    {
      x: 3.3,
      y: 70.3,
      note: {
        en: 'A project without an issue: a free project, which starts from the title that you type.',
        fr: 'Un projet sans ticket : un projet libre, qui part du titre que vous saisissez.',
      },
    },
    {
      x: 36.5,
      y: 95.6,
      at: { fr: { x: 42.7, y: 95.6 } },
      note: {
        en: 'Creates the project at once, with the kind that devaim suggests.',
        fr: 'Crée le projet tout de suite, avec le type que devaim suggère.',
      },
    },
  ],
  'new-project-type': [
    {
      x: 76,
      y: 4.5,
      note: {
        en: 'The issue that you picked, with its labels. The arrow on the left goes back.',
        fr: 'Le ticket que vous avez choisi, avec ses labels. La flèche à gauche revient en arrière.',
      },
    },
    {
      x: 3.3,
      y: 15.3,
      note: {
        en: 'The kind of project. It decides the panels of the project. The keys 1 to 4 choose it too.',
        fr: 'Le type de projet. Il décide des panneaux du projet. Les touches 1 à 4 le choisissent aussi.',
      },
    },
    {
      x: 36,
      y: 55.5,
      at: { fr: { x: 38.5, y: 58.2 } },
      note: {
        en: 'Why devaim suggests this kind: the type of the issue, or one of its labels.',
        fr: 'Pourquoi devaim suggère ce type : le type du ticket, ou l’un de ses labels.',
      },
    },
    {
      x: 96.7,
      y: 59.1,
      at: { fr: { x: 96.7, y: 61.8 } },
      note: {
        en: 'Where the project runs: its repository, its branch and its agent. Click one to change it.',
        fr: 'Où le projet tourne : son dépôt, sa branche et son agent. Cliquez sur l’un d’eux pour le changer.',
      },
    },
    {
      x: 96.7,
      y: 93.3,
      note: {
        en: 'devaim creates the worktree from the base branch, runs the setup command, then starts the agent.',
        fr: 'devaim crée le worktree depuis la branche de base, lance la commande d’installation, puis démarre l’agent.',
      },
    },
  ],
  review: [
    {
      x: 59.4,
      y: 17,
      note: {
        en: 'One review per review skill of feature projects. Choose them in **Settings** → **Skills**.',
        fr: 'Une revue par skill de revue des projets de fonctionnalité. Choisissez-les dans **Paramètres** → **Skills**.',
      },
    },
    {
      x: 59.4,
      y: 23.4,
      note: {
        en: 'The state of each review.',
        fr: 'L’état de chaque revue.',
      },
    },
    {
      x: 35,
      y: 28.6,
      at: { fr: { x: 35, y: 23.8 } },
      note: {
        en: '**Run** starts the review in its own OpenCode session. Follow the **Session**, then open the **Report**.',
        fr: '**Lancer** démarre la revue dans sa propre session OpenCode. Suivez la **Session**, puis ouvrez le **Rapport**.',
      },
    },
    {
      x: 59.4,
      y: 45.7,
      note: {
        en: 'A review needs its skill. Here, the skill is not found on this machine.',
        fr: 'Une revue a besoin de son skill. Ici, le skill est introuvable sur cette machine.',
      },
    },
    {
      x: 59.4,
      y: 63.6,
      note: {
        en: '**Publish on the issue** posts the report of the functional review on GitHub, after you confirm.',
        fr: '**Publier sur le ticket** poste le rapport de la revue fonctionnelle sur GitHub, après votre confirmation.',
      },
    },
    {
      x: 59.4,
      y: 73.6,
      note: {
        en: 'The report, with the screenshots that the review took.',
        fr: 'Le rapport, avec les captures d’écran prises par la revue.',
      },
    },
  ],
  'git-tree': [
    {
      x: 57,
      y: 22,
      note: {
        en: 'Your pull request stack, from the base branch up, with the review status of each pull request.',
        fr: 'Votre pile de pull requests, depuis la branche de base, avec l’état de revue de chaque pull request.',
      },
    },
    {
      x: 59.3,
      y: 31.5,
      note: {
        en: 'The branch of this project, and its pull request.',
        fr: 'La branche de ce projet, et sa pull request.',
      },
    },
    {
      x: 59.3,
      y: 38.5,
      note: {
        en: 'A pull request stacked on it, still a draft.',
        fr: 'Une pull request empilée dessus, encore en brouillon.',
      },
    },
    {
      x: 57,
      y: 47.5,
      note: {
        en: 'The commits of the stack on top of the base branch, and how far this branch is ahead or behind.',
        fr: 'Les commits de la pile au-dessus de la branche de base, et l’avance ou le retard de cette branche.',
      },
    },
  ],
};

// The parts of a note, with the names of buttons apart: they show in bold.
export function splitNote(note: string): { text: string; isName: boolean }[] {
  return note
    .split('**')
    .map((text, index) => ({ text, isName: index % 2 === 1 }))
    .filter(({ text }) => text !== '');
}

// A note as plain text, without the marks of the names.
export function toNoteText(note: string): string {
  return note.replaceAll('**', '');
}
