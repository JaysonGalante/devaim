# Questions rapides

Cliquez sur **+** à côté de **Questions rapides** dans la barre latérale, ou appuyez sur **Ctrl+Maj+K**. Saisissez votre question dans **Message pour l’agent**, puis appuyez sur **Entrée**. Vous n’avez pas besoin de créer un projet, une branche ou un worktree.

## Ce que l’agent peut lire

- Depuis un projet, la question utilise son worktree et son ticket. **Retour à** vous ramène au projet depuis lequel vous avez ouvert la question.
- Ailleurs, le contexte est **Aucun**. L’agent peut répondre à une question générale ou lire un ticket GitHub ou une carte Trello dont vous avez donné le lien.
- Pour interroger un autre projet ou dépôt, choisissez **Associer un contexte**. Un dépôt utilise le dernier commit récupéré de sa branche de base. Choisissez **Récupérer et associer** pour l’actualiser vous-même.

L’agent ne dispose que des outils de lecture intégrés. Le **mode auto** approuve ces lectures sans vous demander. Ouvrez une référence à un fichier pour voir la ligne citée dans la copie lue par l’agent. Les changements de contexte, de modèle, d’effort et de mode auto s’appliquent au message suivant.

## Reprendre ou partager une conversation

Si vous quittez une question sans l’envoyer, sélectionnez son **Brouillon** dans la barre latérale pour la reprendre. Les brouillons restent disponibles jusqu’à la fermeture de devaim. Seul le premier envoi ajoute la question au compteur et à l’historique.

Ouvrez **Tout voir dans l’historique** pour retrouver les anciennes questions, ou utilisez le menu **⋯** d’une question pour la supprimer. Réglez les valeurs par défaut dans **Paramètres → Agent → Langue et agents**.

Si devaim ne peut pas enregistrer une question, cliquez sur **Réessayer d’enregistrer** avant de fermer l’application. Cela enregistre la conversation sans renvoyer la question. Si la suppression a été interrompue, choisissez à nouveau **⋯ → Supprimer** pour terminer.

Si une question devient un travail à faire, **Ajouter à** affiche un aperçu et envoie la conversation comme contexte au projet joint. Son agent conserve ses réglages. **Transformer en projet libre** affiche le même aperçu et vous laisse vérifier le dépôt, la branche et le dossier avant la création. Le projet reprend les réglages de la question. Dans les deux cas, la question reste dans l’historique.

Si l’agent refuse une conversation, devaim la conserve dans l’onglet **Agent** du projet. Cliquez sur son titre pour vérifier le texte. Pour la renvoyer, cliquez sur **Réessayer l’envoi** ou partagez à nouveau cette conversation.

Si vous arrêtez l’agent du projet avant qu’il lise la conversation, cliquez de nouveau sur **Ajouter à** pour reprendre l’envoi. Avant de déplacer le projet, laissez l’agent lire le message en attente ou annulez-le dans l’onglet **Agent**.
