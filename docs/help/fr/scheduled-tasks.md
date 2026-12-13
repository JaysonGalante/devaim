# Tâches planifiées

Une tâche planifiée exécute un prompt avec OpenCode à l'heure que vous choisissez, par exemple une mise en production du lundi.

![Une tâche hebdomadaire dans la liste des tâches planifiées](../images/fr/scheduled-tasks.png)

## Pas à pas : planifier la mise en production du lundi

1. Ouvrez **Tâches planifiées**, puis cliquez sur **Nouvelle tâche**.
2. Nommez-la `Release du lundi`. Dans le prompt, écrivez ce que l'agent doit faire, étape par étape, par exemple : lister les feature flags à activer, puis attendre votre accord.
3. Choisissez où elle s'exécute : le dépôt, ou le worktree d'un projet.
4. Choisissez **lundi** à **12:00**.
5. Choisissez le modèle et l'effort, puis enregistrez.

Une exécution planifiée ne peut rien vous demander. Sans **Approuver automatiquement les permissions des outils**, l'agent s'arrête à la première commande qui demande votre approbation. Ne l'activez que pour des prompts de confiance.

## Suivre les exécutions

Chaque tâche affiche sa prochaine et sa dernière exécution : en cours, réussie, échec, manquée ou interrompue. Cliquez sur **Journal** pour lire ce qu'a fait l'agent, sur **Lancer maintenant** pour la lancer tout de suite, et sur **Mettre en pause** pour arrêter la planification.

## Quand devaim est fermé

Les tâches s'exécutent tant que devaim est ouvert. Une exécution manquée pendant qu'il était fermé apparaît comme **manquée**. Cliquez sur **Lancer maintenant** si elle a encore un sens.
