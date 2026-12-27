# Projet libre

## Pas à pas : d'un titre au travail

1. **Créez le projet.** Dans **Nouveau projet**, saisissez un titre et appuyez sur Entrée. Vous pouvez aussi choisir un ticket ou une carte, puis **Projet libre**.
2. **Dites ce que vous voulez.** Dans l'onglet **Agent**, l'agent lit le ticket, s'il y en a un, et le code, puis vous demande ce que vous voulez, une question à la fois.
3. **Suivez le travail.** L'onglet **Modifications** affiche les fichiers que l'agent modifie. L'onglet **Arbre Git** affiche vos pull requests et les commits de la branche.

![La seconde étape de la fenêtre « Nouveau projet », à partir d'un titre seulement : seul « Projet libre » peut être choisi](../images/fr/free-project.png)

## Ticket

Quand le projet part d'un ticket ou d'une carte, l'onglet **Ticket** l'affiche. **Rafraîchir depuis la source** le recharge. Un projet créé à partir d'un titre seulement n'a pas d'onglet **Ticket**, et son en-tête affiche **Aucun ticket**.

## Modifications

L'onglet **Modifications** montre ce qui a changé : les fichiers pas encore commités, toute la branche, ou un seul commit. Cliquez sur un fichier pour voir son diff.

## Arbre Git

L'onglet **Arbre Git** affiche votre pile de pull requests, et les commits de cette branche au-dessus de la branche de base.

## Bon à savoir

- Seul un projet libre peut partir d'un titre seulement. Les autres types ont besoin d'un ticket ou d'une carte.
- devaim nomme la branche d'après le titre, par exemple `main-explorer-le-cache-des-statistiques` avec la branche de base `main`. La branche ne peut pas être la branche de base : si le titre ne donne pas de nom de branche, par exemple sans lettre latine ni chiffre, saisissez un nom de branche.
- Le brief n'impose aucune méthode : l'agent vous demande ce que vous voulez avant de modifier quoi que ce soit.
- Choisissez les skills des projets libres dans **Paramètres → Skills**. Il n'y a pas de skill intégré.
- L'agent ne publie jamais rien sur GitHub ou Trello de lui-même. Il ouvre une pull request quand vous le lui demandez, dans **Modifications**.
