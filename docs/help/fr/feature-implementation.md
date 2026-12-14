# Développement de fonctionnalité

## Pas à pas : des décisions à la revue

1. **Créez le projet.** Dans **Nouveau projet**, choisissez le ticket, puis **Développement de fonctionnalité**.
2. **Répondez aux questions.** Dans l'onglet **Agent**, l'agent vous interroge sur chaque décision ouverte, une à la fois, avec sa réponse recommandée. Vos réponses vont dans l'onglet **Décisions**.
3. **Approuvez le plan.** L'agent propose un plan et attend votre accord avant de modifier le code.
4. **Suivez la pile.** L'onglet **Arbre Git** affiche vos pull requests et leur statut de revue.
5. **Lancez les revues.** Dans l'onglet **Revue**, lancez chaque revue, puis lisez son rapport.

## Décisions

Avant de planifier, l'agent vous interroge sur chaque décision que le ticket laisse ouverte : une question à la fois, avec sa réponse recommandée. Il note chaque décision dans `.devaim/decisions.md`, qu'affiche l'onglet **Décisions**.

## Arbre Git

![La pile de pull requests d'une fonctionnalité](../images/fr/git-tree.png)

L'onglet **Arbre Git** affiche :

- votre **pile de pull requests** : les pull requests construites les unes sur les autres, leur statut de brouillon et de revue, et la branche de ce projet ;
- les **commits** de la pile au-dessus de la branche de base, et l'avance ou le retard de cette branche.

## Revues

![Les quatre revues d'une fonctionnalité](../images/fr/review.png)

L'onglet **Revue** lance une revue par skill de revue des projets de fonctionnalité, chacune dans sa propre session OpenCode. Choisissez-les dans **Paramètres → Skills**. Par défaut, il y en a quatre :

| Revue                              | Ce qu'elle vérifie                                                |
| ---------------------------------- | ----------------------------------------------------------------- |
| Revue fonctionnelle                | Le changement dans l'application lancée, comme un utilisateur     |
| Vérification d'accessibilité       | Chaque composant d'interface modifié, selon le WCAG 2.2 AA        |
| Revue à froid                      | La pull request, avec un regard neuf                              |
| Chasse aux régressions d'interface | Les régressions que la branche peut provoquer sur d'autres écrans |

Cliquez sur **Lancer**, suivez la session, puis ouvrez le **Rapport**. Une revue a besoin de son skill. Choisissez les skills des projets de fonctionnalité dans **Paramètres → Skills**.

Pour qu'une revue puisse utiliser un navigateur, ajoutez d'abord un connecteur de navigateur : voir **Paramètres → Connecteurs**.
