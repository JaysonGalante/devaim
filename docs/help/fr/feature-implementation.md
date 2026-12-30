# Développement de fonctionnalité

## Pas à pas : des décisions à la revue

1. **Créez le projet.** Dans **Nouveau projet**, choisissez le ticket, puis **Développement de fonctionnalité**.
2. **Répondez aux questions.** Dans l'onglet **Agent**, l'agent vous interroge sur chaque décision ouverte, une à la fois, avec sa réponse recommandée. Vos réponses vont dans l'onglet **Décisions**.
3. **Approuvez le plan.** Dans **Agent**, choisissez **Build** avant de demander à l'agent d'enregistrer le plan. Cliquez sur **Relire le plan**, puis sur **Approuver et implémenter**. Les étapes indiquent votre approbation et le début de l'implémentation. Un plan révisé demande une nouvelle approbation. Après un arrêt ou un échec, ouvrez le plan et cliquez sur **Renvoyer la demande d'implémentation**.
4. **Suivez la pile.** L'onglet **Arbre Git** affiche vos pull requests et leur statut de revue.
5. **Lancez les revues.** Dans l'onglet **Revue**, lancez chaque revue, puis lisez son rapport. Publiez le rapport de la revue fonctionnelle sur le ticket.

La fenêtre de relecture affiche le texte exact du plan sous l'aperçu. L'approbation d'un plan révisé remplace la demande précédente si elle est en attente. Si l'agent l'a déjà reçue, arrêtez-le ou attendez la fin de son travail et de celui de ses sous-agents. Avant de déplacer le projet, retirez toute demande d'implémentation en attente.

Après la réouverture, une demande peut rester en attente dans une conversation au repos. Cliquez sur **Relire le plan**, puis sur **Reprendre l'implémentation en attente**.

## Décisions

Avant de planifier, l'agent vous interroge sur chaque décision que le ticket laisse ouverte : une question à la fois, avec sa réponse recommandée. Il note chaque décision dans `.devaim/decisions.md`, qu'affiche l'onglet **Décisions**.

## Arbre Git

![La pile de pull requests d'une fonctionnalité](../images/fr/git-tree.png)

L'onglet **Arbre Git** affiche :

- votre **pile de pull requests** et chaque branche supplémentaire que l'agent inscrit dans `.devaim/branches.json` ou vers laquelle il déplace sa session (`session.moved`), empilée ou côte à côte, locale ou poussée, dans n'importe quel dépôt configuré, avec sa pull request et son statut de revue ;
- la branche où travaille actuellement l'agent (**Agent ici**) ainsi que toute branche dont le worktree a été supprimé à la main (**Worktree absent**, avec un bouton **Retirer de la liste**) ;
- les **commits** de la pile au-dessus de la branche de base, et l'avance ou le retard de cette branche.

## Revues

![Les quatre revues d'une fonctionnalité, et le rapport de la revue fonctionnelle avec sa capture d'écran](../images/fr/review.png)

L'onglet **Revue** lance une revue par skill de revue des projets de fonctionnalité, chacune dans sa propre session OpenCode. Choisissez-les dans **Paramètres → Skills**. Par défaut, il y en a quatre :

| Revue                              | Ce qu'elle vérifie                                                |
| ---------------------------------- | ----------------------------------------------------------------- |
| Revue fonctionnelle                | Le changement dans l'application lancée, comme un utilisateur     |
| Vérification d'accessibilité       | Chaque composant d'interface modifié, selon le WCAG 2.2 AA        |
| Revue à froid                      | La pull request, avec un regard neuf                              |
| Chasse aux régressions d'interface | Les régressions que la branche peut provoquer sur d'autres écrans |

Cliquez sur **Lancer**, suivez la session, puis ouvrez le **Rapport**. Une revue est **Terminée** quand son agent et ses sous-agents ont fini. Sa session reste ouverte : écrivez-y pour continuer, et la revue repart. **Relancer** démarre une nouvelle session. Si l'agent travaille encore, devaim demande avant de l'arrêter. Une revue a besoin de son skill. Choisissez les skills des projets de fonctionnalité dans **Paramètres → Skills**.

Pour qu'une revue puisse utiliser un navigateur, ajoutez d'abord un connecteur de navigateur : voir **Paramètres → Connecteurs**.

### Le rapport de la revue fonctionnelle

Le rapport de la **Revue fonctionnelle** s'affiche comme une page, avec les captures d'écran que la revue enregistre dans `.devaim/reviews/functional-review/`.

- **Modifier** ouvre le rapport dans l'éditeur, et **Aperçu** affiche de nouveau la page. Vos modifications sont enregistrées dans `.devaim/reviews/functional-review.md`.
- **Publier sur le ticket** publie le rapport en commentaire sur le ticket GitHub du projet. devaim vous demande d'abord de confirmer, et nomme le ticket et, quand le rapport a des captures d'écran, la branche `devaim-reviews` du dépôt où il les envoie, pour que GitHub les affiche. Les captures d'écran restent sur cette branche, même si le commentaire est modifié ou supprimé.
- Ensuite, l'onglet affiche le lien vers le commentaire, et **Mettre à jour le commentaire** remplace son texte par le rapport. Si le commentaire a été supprimé sur GitHub, devaim le signale et propose de nouveau **Publier sur le ticket**.
- Une image que vous collez ou envoyez dans l'éditeur est enregistrée dans `.devaim/reviews/functional-review/`, pour qu'elle s'affiche dans le rapport et parte sur GitHub avec lui.

![La confirmation avant que devaim publie le rapport](../images/fr/review-publish.png)

![Le rapport publié, avec le lien vers le commentaire](../images/fr/review-published.png)

La publication a besoin de la CLI GitHub, connectée. Elle n'est pas proposée pour une carte Trello ni pour un projet sans ticket. Les revues ne publient jamais rien elles-mêmes : seul le bouton publie.
