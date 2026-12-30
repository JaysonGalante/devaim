# Projets

## Les quatre types de projet

| Type                            | À utiliser pour                                                                             | L'agent commence par                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Investigation de bug            | Trouver la cause racine d'un bug et choisir un correctif                                    | Enquêter, puis rédiger un rapport et un fichier de statut               |
| Projet DRI                      | Piloter une fonctionnalité de bout en bout                                                  | Résumer la fonctionnalité, les spécifications et les questions ouvertes |
| Développement de fonctionnalité | Construire une fonctionnalité                                                               | Vous interroger sur les décisions ouvertes, puis proposer un plan       |
| Projet libre                    | Faire tout autre travail : un spike, un refactoring, une tâche de maintenance, une question | Vous demander ce que vous voulez                                        |

Un projet libre peut aussi partir d'un titre seulement, sans ticket ni carte.

## Le type suggéré

**Nouveau projet** suggère un type d'après le ticket, et dit pourquoi. Vous pouvez en choisir un autre.

| Ce que le ticket contient                                           | Type suggéré                    |
| ------------------------------------------------------------------- | ------------------------------- |
| Le type de ticket `Bug`, ou le label `bug`                          | Investigation de bug            |
| Le type de ticket `Feature`, ou le label `feature` ou `enhancement` | Développement de fonctionnalité |
| Seulement un titre                                                  | Projet libre                    |

- Le type du ticket l'emporte sur les labels. Sans type de ticket, des labels qui indiquent deux types n'en suggèrent aucun.
- Rien dans un ticket n'indique un projet DRI : choisissez-le vous-même.
- La liste des tickets suit les labels seulement. devaim lit le type du ticket une fois que vous l'avez choisi.

## Dépôt

Chaque projet appartient à l'un des dépôts configurés dans **Paramètres → Dépôts**. La fenêtre **Nouveau projet** sélectionne le dépôt par défaut. Lorsque vous donnez le lien d'un ticket GitHub, devaim sélectionne le dépôt dont le remote `origin` correspond à son `owner/repo` et propose une branche basée sur la branche de base de ce dépôt. Les références courtes (`#95`) sont lues depuis le dépôt sélectionné, sauf si un ticket qui vous est assigné a ce numéro. Si aucun dépôt configuré ne correspond au lien, devaim conserve le dépôt choisi, indique de quel `owner/repo` vient le ticket et propose un lien vers **Paramètres → Dépôts** ; vous pouvez quand même créer le projet.

## Dossiers

Les dossiers regroupent vos projets dans la barre latérale, par exemple par squad, par epic ou par type de travail. Un dossier peut contenir d'autres dossiers.

![Des projets regroupés dans des dossiers imbriqués](../images/fr/folders.png)

### Pas à pas : organiser vos projets

1. Cliquez sur le bouton **dossier** à côté de **Projets** et nommez le dossier, par exemple `Squad Tableaux`.
2. Survolez le dossier et cliquez sur **⋯**. Choisissez **Nouveau sous-dossier** pour ajouter un dossier à l'intérieur, par exemple `Bugs`.
3. Pour déplacer un projet, faites-le glisser sur un dossier. Vous pouvez aussi cliquer sur son **⋯**, choisir **Déplacer vers…**, puis sélectionner le dossier.
4. Pour créer un projet directement dans un dossier, cliquez sur le **⋯** du dossier, puis sur **Nouveau projet ici**. La fenêtre **Nouveau projet** a aussi un champ **Dossier**, sous **Plus**.

![Le menu d'un dossier](../images/fr/folder-menu.png)

- Cliquez sur un dossier pour le replier ou le déplier. Le nombre à droite compte ses projets, sous-dossiers compris.
- Le bouton avec les deux flèches replie ou déplie tous les dossiers d'un coup.
- Quand le projet ouvert est dans un dossier replié, le nom du dossier devient vert et passe en gras.
- **Supprimer le dossier** supprime le dossier et tout son contenu, après une seule confirmation. La confirmation indique combien de projets et de sous-dossiers seront supprimés, et liste les projets qui ont des modifications non commitées, qui seront perdues.
- Chaque projet du dossier est supprimé comme avec **Supprimer** : son agent, ses terminaux et ses tâches planifiées en cours s'arrêtent, le dossier de son worktree est supprimé, et sa branche reste dans le dépôt.
- Si devaim ne peut pas supprimer un projet, il supprime le reste et indique quel projet a échoué, et pourquoi. Les dossiers qui contiennent encore ce projet restent : supprimez à nouveau le dossier une fois la cause corrigée.

## Le ticket

L'onglet **Ticket** affiche `.devaim/issue.md`, que l'agent lit en premier :

- Les informations du ticket, une par ligne. Pour un ticket GitHub : son type, son état, son auteur, les personnes assignées, son jalon, ses étiquettes et ses dates. Pour une carte Trello : sa liste, ses membres, son échéance et ses étiquettes.
- La description, puis les commentaires. devaim lit tous les commentaires d'une carte Trello.
- Les images hébergées par GitHub ou Trello, téléchargées dans `.devaim/issue-media/` pour que l'agent puisse les ouvrir, même celles d'un dépôt privé. Les images d'autres sites restent des liens.
- Pour un ticket GitHub, une section **Relations** : le ticket parent, les sous-tickets, les tickets qui le bloquent et ceux qu'il bloque, et les pull requests liées. Lire le type, le parent, les sous-tickets et les tickets qui le bloquent ou qu'il bloque demande la CLI GitHub 2.94 ou une version plus récente : avec un `gh` plus ancien, la section le dit. Quand `gh` ne peut pas lire les informations et les relations pour une autre raison, par exemple un jeton sans accès aux pull requests, devaim lit quand même le ticket, et la section donne la réponse de `gh`.

**Rafraîchir depuis la source** recharge le ticket. Si le ticket a été renommé, le projet prend le nouveau titre, dans la barre latérale et dans son brief. Sa branche et son dossier gardent leur nom.

## L'agent

- L'onglet **Agent** contient votre conversation avec l'agent, qui travaille dans le worktree avec OpenCode.
- Un bouton dans l'en-tête montre le modèle et l'effort. Cliquez dessus pour les changer, pour ce projet seulement. Quand le modèle ne peut pas fonctionner, le bouton a une icône d'avertissement, et son panneau dit pourquoi.
- Le **Mode auto** laisse l'agent lancer des commandes sans demander. Les connecteurs que vous avez désactivés restent bloqués.
- Un changement du modèle, de l'effort, du mode auto ou d'un connecteur s'applique tout seul. Pour un autre fournisseur ou un connecteur, devaim attend que l'agent ait fini.
- L'onglet **Shell** est un terminal dans le worktree.

### La conversation

- **Écrivez à l'agent** dans le champ en bas. **Entrée** envoie, et **Maj+Entrée** passe à la ligne.
- **Tapez `/`** au début du message pour les commandes et les skills. Les flèches se déplacent dans la liste, **Entrée** en prend un, et **Échap** la ferme. Une commande du dépôt peut lancer un programme sans demander. Lisez-la d'abord dans un dépôt qui n'est pas à vous.
- **Tapez `@`**, ou cliquez sur **Fichier**, pour un fichier ou un dossier du projet. Il part avec le message si c'est un texte en UTF-8, une image ou un PDF. Pour un autre, l'agent n'a que son nom.
- **Joignez** des fichiers et des images de votre ordinateur. Cliquez sur **Joindre**, déposez-les sur la conversation, ou collez-les dans le champ. Il prend les textes en UTF-8, les images PNG, JPEG, GIF et WebP, les PDF, les vidéos et les sons. Tous les modèles ne regardent pas une vidéo et n'écoutent pas un son : l'agent le dit alors. Tous les fichiers d'un message peuvent faire 10 Mo ensemble.
- **Choisissez l'agent** avec le bouton sous le champ. **Build** fait le travail. **Plan** le prépare. Ni lui ni ses sous-agents ne modifient un fichier du projet, même en mode auto, mais ils peuvent quand même lancer des commandes. Une commande `/` peut nommer son propre agent, qui peut modifier des fichiers. Les agents de votre configuration OpenCode y sont aussi.
- **Envoyez pendant qu'il travaille** : le message attend sous la conversation, et l'agent le lit à sa prochaine étape. **Annuler** le reprend.
- **Arrêter**, ou **Échap** dans le champ, arrête l'agent et ses sous-agents.
- **Les lignes en vert s'ouvrent.** Elles montrent ce que l'agent a pensé, quels outils il a utilisés, sur quoi, et ce qu'ils ont donné.
- **Quand l'agent modifie un fichier**, la conversation montre les lignes qui changent. **Ouvrir dans Modifications** ouvre le fichier dans l'onglet **Modifications**, sur sa branche. Un nouveau fichier est une ligne qui s'ouvre.
- **Quand l'agent interroge un sous-agent**, une ligne le dit, avec **En cours** pendant qu'il travaille. Ouvrez-la pour suivre ce que fait le sous-agent, et pour lire sa réponse. Ce qu'il vous demande s'affiche à la fin de la conversation.
- **Quand vous cliquez sur un bouton comme Implémenter ce correctif**, devaim écrit le message pour vous. Il s'affiche en une ligne. Ouvrez-la pour lire tout le texte.
- **Nouvelle conversation**, sous le champ, repart de zéro. devaim demande **On commence ?** Cliquez sur **Commencer**, et l'agent suit le brief du projet. Ou écrivez votre premier message : l'agent lit le brief, puis fait seulement ce que vous demandez. La dernière conversation reste dans **Paramètres → Historique**.
- **Les images, les vidéos et les sons** s'affichent dans la conversation. Ce sont ceux que vous envoyez, et ceux qu'un outil donne, comme une capture d'écran. Ceux du projet s'affichent aussi, quand l'agent les nomme. Cliquez sur une image pour la voir en grand.
- **Rien du web ne se charge tout seul.** Une adresse peut envoyer dehors ce que l'agent a lu. devaim l'affiche, et vous cliquez sur **Charger depuis** pour voir l'image.
- **Quand l'agent demande une permission**, une carte montre la commande ou le fichier. **Autoriser une fois** et **Refuser** valent pour cette fois. **Toujours autoriser** vaut pour tout le dépôt. **Refuser et dire pourquoi** laisse l'agent continuer autrement.
- **Quand l'agent pose une question**, choisissez une réponse, ou écrivez la vôtre. **Ignorer** arrête l'agent.
- **Redémarrer l'agent**, la flèche sous le champ, le relance sur la même conversation. Utilisez-la après un changement dans les **Paramètres**, ou quand **Arrêter** ne marche pas.
- **Les plugins d'OpenCode** qui changent son apparence dans un terminal n'ont aucun effet dans cet onglet.

### Le travail de l'agent

Le haut de l'onglet **Agent** dit ce que fait l'agent, où que vous soyez dans la conversation :

- **L'état** : l'agent travaille, vous attend, ou a terminé. À côté, il y a la durée de son travail, avec le temps où il vous a attendu.
- **Les étapes** de son travail, pour une tâche d'au moins 3 étapes. Une étape faite a une coche, et celle en cours est en gras. Certains modèles ne donnent jamais leurs étapes. Vous pouvez désactiver les étapes dans **Paramètres → Agent → Langue et agents**.
- **Les fichiers** que la branche du projet modifie, avec les lignes ajoutées et supprimées. Cliquez dessus pour ouvrir **Modifications**.
- **Le contexte** : quelle part de la conversation le modèle garde. Quand il est plein, l'agent continue à partir d'un résumé.
- **Le coût** de la conversation, avec ses sous-agents, aux prix qu'OpenCode connaît. Il ne s'affiche pas avec un modèle gratuit, ni avec un abonnement Claude.

La flèche à droite réduit tout cela à une ligne. Chaque projet retient votre choix.

## Modifications

L'onglet **Modifications** montre ce qui a changé dans le worktree. Le sélecteur en haut propose trois vues :

- **Non commitées** liste les fichiers modifiés et pas encore commités.
- **Toute la branche** liste les mêmes fichiers, puis ceux que les commits de la branche modifient depuis son départ de la branche de base.
- **Par commit** liste les commits de la branche, le plus récent en dernier, sans les commits de fusion. Choisissez un commit pour voir ses fichiers.

L'arborescence raccourcit les suites de dossiers. Les commandes au-dessus des fichiers replient ou déplient tous les dossiers, ou affichent une liste de chemins.
Un dossier replié affiche le nombre total de commentaires sur ses fichiers. Le filtre cherche dans les noms et chemins, puis ouvre les dossiers des fichiers trouvés.
Effacez le filtre pour rétablir les dossiers repliés. Le projet retient votre choix d'arborescence ou de liste à plat.

Cliquez sur un fichier pour voir son diff :

- Le code est en couleur, dans le langage du fichier. Le nom de ce langage s'affiche à côté du chemin.
- Chaque ligne a son numéro avant et après la modification.
- Les flèches et les touches **Page préc.**, **Page suiv.**, **Début** et **Fin** passent d'une ligne à l'autre.
- Une modification dans un fichier très long, ou dans un langage que devaim ne connaît pas, s'affiche sans couleur.

Cochez **Relu** dans l'en-tête du diff pour marquer la version relue. La progression compte les fichiers qui correspondent au filtre, même dans les dossiers repliés.
Les marques restent sur cet ordinateur quand vous fermez devaim. Si une actualisation détecte une nouvelle modification, le fichier redevient non relu.

Dans l'en-tête du diff, **Fichier précédent** et **Fichier suivant** suivent l'ordre des fichiers visibles. Ces commandes se désactivent si le fichier sélectionné est masqué.

Vous pouvez commenter une ligne pour l'agent, dans chaque vue :

1. Passez le pointeur sur la ligne et cliquez sur **+**, ou appuyez sur **Entrée** sur la ligne.
2. Écrivez votre commentaire, puis cliquez sur **Ajouter le commentaire** ou appuyez sur **Ctrl+Entrée**. Sur un Mac, appuyez sur **Commande+Entrée**.
3. Cliquez sur **Envoyer 2 commentaires à l'agent**, au-dessus des vues. L'agent reçoit tous les commentaires en un seul message. Il modifie le code et commite. Il ne pousse que si la branche a une pull request ouverte.

Ce que deviennent vos commentaires :

- Ils restent sur cet ordinateur jusqu'à ce que l'agent les ait, même si vous quittez devaim.
- Un commentaire encore ouvert dans son éditeur n'est pas envoyé.
- Un commentaire suit sa ligne quand l'agent modifie le fichier. Quand la ligne n'existe plus, le commentaire s'affiche au-dessus du diff, avec l'ancienne ligne.
- **Toute la branche** les affiche tous, et les compte pour chaque fichier. Quand plus rien ne change dans un fichier, il passe dans **Autres fichiers commentés**.
- Quand le projet a plusieurs branches, le bouton envoie les commentaires de la branche que vous voyez. Chaque branche garde les siens.
- Quand vous déplacez le projet vers une autre branche, les commentaires de l'ancienne ne s'affichent plus.

Au-dessus des vues, une carte affiche la pull request de la branche, avec sa CI et sa revue. **Ouvrir sur GitHub** l'ouvre dans votre navigateur.

- Quand la branche a des modifications et pas de pull request, cliquez sur **Demander à l'agent d'ouvrir la pull request**. L'agent commite ce qui reste, pousse la branche et ouvre la pull request. La carte l'affiche en moins d'une minute.
- Quand la pull request est fusionnée ou fermée, ses lignes ne prennent plus de commentaire. Les fichiers pas encore commités en prennent toujours. Vous pouvez encore envoyer les commentaires écrits avant.
- Quand la branche reçoit ensuite un nouveau commit, le bouton revient pour une nouvelle pull request. Toutes les lignes prennent à nouveau des commentaires.
- Un projet DRI n'a pas ce bouton. Quand sa branche a une pull request, la carte l'affiche.
- La carte a besoin de la CLI GitHub, connectée, et d'un dépôt sur GitHub. Quand devaim ne peut pas lire GitHub, la raison s'affiche au-dessus de la carte.

L'onglet s'ouvre sur **Toute la branche** dès que la branche a des commits, et sur **Non commitées** avant. Quand vous choisissez une vue, devaim la garde pour le projet.

Quand le projet a plusieurs branches, une liste déroulante au-dessus de la carte choisit celle que vous voyez :

- Elle a deux onglets : vos pull requests, et les branches qui n'en ont pas. La recherche porte sur les deux, par numéro, par titre ou par branche.
- Chaque pull request affiche un seul état, le plus urgent d'abord, comme **CI en échec**. Celles qui sont fusionnées ou fermées viennent en dernier.
- Un point rouge sur la liste dit qu'une autre branche vous attend : sa CI a échoué, ou elle a des commentaires à envoyer.
- devaim ouvre l'onglet sur la dernière branche que vous avez choisie.

Une branche peut être posée sur une autre : sa pull request est basée sur elle, ou l'agent l'a commencée de là.

- **Toute la branche** et **Par commit** montrent alors le travail de cette branche seulement, sans celle du dessous. La carte dit où la branche se trouve dans sa pile.
- Quand vous envoyez des commentaires sur une branche qui en porte d'autres, devaim les liste d'abord. Si vous continuez, l'agent fait vos modifications, puis les fusionne dans chaque branche de la liste. Il ne réécrit pas les commits déjà présents. **Annuler** n'envoie rien.
- **Demander à l'agent une autre pull request**, à la fin de la liste, demande la suivante au-dessus de la pile. Un projet DRI ne l'a pas.
- Une de vos pull requests ouvertes peut être dans la pile alors que sa branche n'a pas de worktree ici. devaim la marque **Hors de ce projet**, et montre ses fichiers tels que GitHub les a. Avant que vos commentaires la modifient, devaim vous avertit et demande si vous voulez continuer.

Tant que l'onglet est affiché, devaim lit les fichiers toutes les 5 secondes, et GitHub toutes les minutes. La flèche en haut à droite relit les deux tout de suite. Le temps affiché à côté, comme « il y a 2 min », dit quand devaim a lu GitHub pour la dernière fois. **Arbre Git**, **Maquettes** et **Paramètres → Historique** ont la même flèche.

## Déplacer un projet

**Déplacer** est le dossier avec une flèche dans l'en-tête du projet. Ce bouton déplace le projet vers une nouvelle branche de n'importe quel dépôt configuré :

- devaim propose une branche à partir du projet, refuse la branche de base ou une branche déjà utilisée par un autre projet, crée le nouveau worktree, y copie `.devaim/`, déplace la session OpenCode de l'agent pour conserver la conversation, et redémarre l'agent, la commande d'installation et les tâches planifiées en cours dans le nouveau dossier.
- Une fois le projet déplacé, devaim propose de supprimer l'ancien worktree et sa branche (ainsi que les autres worktrees et branches suivis) s'ils n'ont aucune modification non commitée ni aucun commit manquant sur le dépôt distant. Sinon il les conserve et explique pourquoi.
- Si une étape échoue, le projet reste sur son ancien dossier et devaim supprime le nouveau worktree qu'il avait créé.

## Supprimer un projet

**Supprimer** est la corbeille rouge dans l'en-tête du projet. Elle arrête l'agent, les terminaux et les tâches planifiées en cours dans le projet, propose de supprimer les autres worktrees et branches suivis qui sont propres et poussés, puis efface le dossier du worktree principal. Sa branche reste dans le dépôt. Si le worktree contient des modifications non commitées, devaim les liste et vous redemande confirmation.
