# Tâches planifiées

Une tâche planifiée exécute un prompt avec OpenCode à l'heure que vous choisissez, par exemple une mise en production du lundi.

![Une tâche hebdomadaire dans la liste des tâches planifiées](../images/fr/scheduled-tasks.png)

## Pas à pas : planifier la mise en production du lundi

1. Ouvrez **Tâches planifiées**, puis cliquez sur **Nouvelle tâche**.
2. Nommez-la `Release du lundi`. Dans le prompt, écrivez ce que l'agent doit faire, étape par étape, par exemple : lister les feature flags à activer, puis attendre votre accord.
3. Choisissez où elle s'exécute : le dépôt, ou le worktree d'un projet.
4. Choisissez **lundi** à **12:00**. Pour une seule exécution, choisissez **Une fois** et une date dans le futur.
5. Choisissez le modèle et l'effort, puis enregistrez.

Une exécution planifiée ne peut rien vous demander. Sans **Approuver automatiquement les permissions des outils**, l'agent s'arrête à la première commande qui demande votre approbation. Ne l'activez que pour des prompts de confiance.

## Suivre les exécutions

Chaque tâche affiche sa prochaine et sa dernière exécution : **En cours**, **Réussie**, **Échec**, **Manquée**, **Interrompue** ou **Arrêtée**. Cliquez sur **Journal** pour lire ce qu'a fait l'agent, sur **Lancer maintenant** pour la lancer tout de suite, et sur **Mettre en pause** pour arrêter la planification. Après **Lancer maintenant**, le journal s'ouvre à la fin de l'exécution. Un journal ouvert suit l'exécution.

devaim met en pause une tâche à exécution unique quand sa date arrive. Pour la relancer, cliquez sur **Modifier** et donnez-lui une nouvelle date.

## Quand devaim est fermé

Les tâches s'exécutent tant que devaim est ouvert. Une exécution manquée pendant qu'il était fermé apparaît comme **Manquée**. Cliquez sur **Lancer maintenant** si elle a encore un sens.

## Quand une exécution s'arrête avant la fin

- Quitter devaim arrête une tâche en cours et tous les programmes qu'elle a lancés. Sa dernière exécution apparaît comme **Arrêtée**, son journal se termine par la raison, et une notification derrière la cloche vous rappelle de la relancer.
- Supprimer le projet dans lequel une tâche s'exécute, ou le dossier qui contient ce projet, arrête l'exécution de la même façon, sans notification.
- Supprimer une tâche en cours arrête aussi son exécution, avec tous les programmes qu'elle a lancés. La tâche quitte la liste aussitôt, et son journal se ferme.
- Si devaim se ferme de façon inattendue pendant une exécution, après un plantage ou une fermeture forcée, il ne peut plus la suivre : elle apparaît comme **Interrompue** à la prochaine ouverture de devaim.
