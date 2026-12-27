# Investigation de bug

## Pas à pas : du ticket au correctif

1. **Créez le projet.** Dans **Nouveau projet**, choisissez le bug, puis **Investigation de bug**. L'agent lit le ticket et commence son investigation.
2. **Suivez le tableau de bord.** Pendant que l'agent travaille, il met à jour la confiance, la cause racine et les correctifs possibles. Vous n'avez pas besoin de rafraîchir.
3. **Lisez et complétez le rapport.** Ouvrez l'onglet **Investigation**. Ajoutez ce que vous savez, comme un détail client ou une ligne de log. L'agent lit vos modifications.
4. **Désactivez ce que l'agent ne doit pas utiliser.** Dans **Connecteurs**, désactivez un outil, par exemple le shell MongoDB. L'agent prend le changement dès qu'il a fini.
5. **Choisissez un correctif.** Cliquez sur **Détails** pour lire ce que change un correctif. Puis cliquez sur **Implémenter ce correctif** sur le correctif que vous préférez. L'agent explique son plan, puis modifie le code avec un test qui échoue sans le correctif. Si l'agent attend une permission, répondez dans l'onglet **Agent** : l'agent lit votre choix ensuite.

![Le tableau de bord d'une investigation de bug](../images/fr/bug-dashboard.png)

## Tableau de bord

- **Confiance** : à quel point l'agent est sûr de la cause racine, de 0 à 100 %, avec sa raison.
- **Cause racine** : l'hypothèse actuelle.
- **Correctifs possibles** : chaque correctif avec son effort et son risque. **Détails** ouvre le correctif dans une fenêtre : son effort, son risque, et ce que l'agent en a écrit, comme les fichiers à modifier, les étapes, les tests et les compromis. Vous pouvez aussi implémenter le correctif depuis cette fenêtre.
- **Connecteurs** : les serveurs MCP et les outils en ligne de commande que l'agent peut utiliser.

![Les détails d'un correctif](../images/fr/fix-details.png)

L'agent tient `.devaim/investigation-status.json` à jour. Le tableau de bord le relit dès qu'il change. Quand l'agent marque l'investigation comme terminée, devaim vous prévient.

## Investigation

L'onglet **Investigation** est un éditeur de document pour `.devaim/investigation.md`. Utilisez la barre d'outils, ou tapez `/` pour insérer un bloc. devaim enregistre pendant que vous tapez.

![Le rapport d'investigation dans l'éditeur de document](../images/fr/investigation-editor.png)

L'agent écrit dans le même fichier. S'il modifie le fichier pendant que vous l'éditez, devaim vous demande quelle version garder. Tant que vous n'avez pas choisi, votre texte reste sur cet ordinateur, même si vous quittez devaim ou déplacez le projet.

Les images que vous ajoutez vont dans `.devaim/investigation/`, pour que l'agent puisse les ouvrir.

## Bon à savoir

L'agent ne publie jamais rien sur GitHub ou Trello de lui-même : vous relisez tout d'abord. Il ouvre une pull request quand vous le lui demandez, dans **Modifications**.
