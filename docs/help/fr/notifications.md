# Notifications

devaim vous prévient quand un travail se termine ou échoue : vous pouvez faire autre chose pendant que les agents travaillent.

![La liste des notifications derrière la cloche](../images/fr/notifications.png)

## Pas à pas : suivre une longue investigation

1. Créez une investigation de bug, puis passez à une autre application.
2. Quand l'agent marque l'investigation comme terminée, une notification système apparaît : **Investigation terminée**.
3. Cliquez sur la notification. devaim passe au premier plan et ouvre le projet.
4. Plus tard, cliquez sur la cloche à côté de **Projets** pour retrouver les notifications manquées.

## Ce que devaim notifie

| Notification           | Quand                                                                                                           |
| ---------------------- | --------------------------------------------------------------------------------------------------------------- |
| Tâches planifiées      | Une exécution planifiée réussit ou est manquée.                                                                 |
| Investigation terminée | L'agent marque une investigation de bug comme terminée.                                                         |
| Agent terminé          | L'agent d'un projet vous attend, alors que devaim n'est pas au premier plan.                                    |
| Erreurs                | Une installation, une exécution planifiée ou un agent échoue, ou une exécution s'arrête car devaim a été fermé. |
| Nouvelle version       | La vérification automatique trouve une nouvelle version de devaim.                                              |

## Où apparaissent les notifications

- **Notification système** : seulement quand la fenêtre de devaim n'est pas au premier plan. Cliquez dessus pour ouvrir le projet, les tâches planifiées ou **Paramètres → À propos**.
- **Cloche** : à côté de **Projets**, avec le nombre de notifications non lues. Elle garde les 100 dernières. Les nouvelles notifications restent non lues jusqu'à ce que vous fermiez la liste. Cliquez sur l'une d'elles pour ouvrir ce qu'elle concerne, ou sur **Effacer** pour vider la liste.

## Choisir vos notifications

1. Ouvrez **Paramètres → Notifications**.
2. Désactivez les types que vous ne voulez pas. devaim ne les affiche plus, ni dans le système ni derrière la cloche.

## Bon à savoir

- La première fois, macOS demande si devaim peut envoyer des notifications. Si vous avez refusé, autorisez-le dans **Réglages Système → Notifications → devaim**.
- **Agent terminé** ne notifie pas pendant que vous êtes dans devaim. Le nombre sur le bouton **Vue d'ensemble** vous le dit à la place.
- Les revues et les sous-agents d'un projet ne notifient pas : seul son agent principal le fait.
