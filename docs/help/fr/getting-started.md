# Bien démarrer

devaim transforme un ticket GitHub ou une carte Trello en **projet** : un worktree git sur sa propre branche, un agent OpenCode qui connaît déjà le ticket, et les panneaux dont ce type de travail a besoin. Un projet libre peut aussi partir d'un titre seulement.

![La fenêtre de devaim avant le premier projet](../images/fr/welcome.png)

## Pas à pas : configurer devaim (5 minutes)

1. **Vérifiez les dépôts.** Ouvrez **Paramètres → Dépôts**. Vérifiez le clone principal (par exemple `~/git/app`), le dossier des worktrees, la branche de base et la commande d'installation qui prépare un nouveau worktree. Par défaut, la branche de base est `main` et il n'y a pas de commande d'installation.
2. **Connectez un fournisseur de modèles.** Ouvrez **Paramètres → Fournisseurs de modèles**. Sous **Vertex AI**, suivez les trois étapes : installez la Google Cloud CLI, connectez-vous avec le compte Google de votre entreprise, puis saisissez l'ID du projet. Aucune clé à copier. Avec une offre Claude Pro, Max ou Ultra, vous pouvez utiliser **Abonnement Claude** à la place. OpenCode a aussi des modèles gratuits, qui envoient vos prompts à des tiers : devaim les garde désactivés tant que vous n'activez pas **Modèles gratuits d'OpenCode** en haut de la page. Ne les utilisez jamais avec des données de l'entreprise.
3. **Ajoutez vos comptes.** Ouvrez **Paramètres → Comptes**. GitHub utilise la CLI `gh` : à partir de la version 2.94, elle lit aussi le type d'un ticket, son parent, ses sous-tickets et les tickets qui le bloquent ou qu'il bloque. Ajoutez votre clé et votre jeton Trello pour charger les cartes, votre jeton Confluence pour les projets DRI, et votre jeton Figma pour voir les maquettes.
4. **Importez votre configuration Claude Code (optionnel).** **Paramètres → Import** récupère vos mémoires, serveurs MCP, permissions et skills de plugins depuis Claude Code.

## Pas à pas : créer votre premier projet

1. Cliquez sur **+** à côté de **Projets**, ou sur **Nouveau projet** au milieu de la fenêtre.
2. Sous **Qui vous sont assignés**, cliquez sur un ticket ou une carte. Vous pouvez aussi coller le lien d'un ticket GitHub ou d'une carte Trello, ou saisir `#12345`, puis appuyer sur Entrée. Pour démarrer un projet libre sans ticket, saisissez un titre.
3. Choisissez le type de projet. devaim en suggère un quand le type ou les labels du ticket l'indiquent, et dit pourquoi.
4. Vérifiez le dépôt, la branche et l'agent, sous les types de projet. Cliquez sur l'un d'eux pour le changer. Cliquez ensuite sur **Créer le projet**.

![La première étape de la fenêtre « Nouveau projet » : un champ, et les tickets qui vous sont assignés](../images/fr/new-project.png)

![La seconde étape : les types de projet, puis le dépôt, la branche et l'agent](../images/fr/new-project-type.png)

Pour aller plus vite, appuyez sur Ctrl+Entrée à la première étape, ou sur ⌘+Entrée sur macOS. devaim crée alors le projet tout de suite, avec le type qu'il suggère. S'il reste quelque chose à décider, comme le type, il affiche la seconde étape.

devaim crée le worktree depuis `origin/<branche de base>`, lance la commande d'installation dans l'onglet **Installation**, puis démarre l'agent dans l'onglet **Agent**.

## La fenêtre

![Une investigation de bug : les documents du projet à gauche, l'agent à droite](../images/fr/bug-dashboard.png)

- **Barre latérale de gauche** : vos projets et dossiers, avec la cloche des notifications au-dessus. En dessous, quatre icônes ouvrent **Vue d'ensemble** (une maison), **Tâches planifiées** (une horloge), **Paramètres** (un engrenage) et **Aide** (un point d'interrogation). Placez le pointeur sur une icône pour lire son nom.
- **Panneau de gauche** : les documents du projet : tableau de bord, ticket, modifications…
- **Panneau de droite** : les terminaux : **Agent**, **Shell** et **Installation**. Faites glisser la barre entre les panneaux pour les redimensionner.
- **Clavier dans les onglets** : Tab ne s'arrête que sur l'onglet ouvert de chaque panneau, puis les flèches gauche et droite ouvrent l'onglet précédent ou suivant, et Début et Fin (Fn+flèche gauche et Fn+flèche droite sur un Mac portable) le premier ou le dernier.
- **Clavier dans un terminal** : Tab, Maj+Tab et Échap vont au programme. Appuyez sur **Ctrl+Tab** pour sortir du terminal vers l'élément suivant, ou sur **Ctrl+Maj+Tab** vers l'élément précédent. Cela fonctionne dans tous les terminaux : **Agent**, **Shell**, **Installation**, les sessions de revue et les terminaux des **Paramètres**. Tant qu'un terminal a le focus, une ligne en dessous rappelle ces touches.
- **En-tête** : un bouton avec le modèle et l'effort de l'agent, puis son **Mode auto**. Cliquez sur le bouton pour changer le modèle ou l'effort. Après un changement, cliquez sur **Redémarrer l'agent** : la conversation continue.

## Le dossier `.devaim`

Chaque worktree a un dossier `.devaim/`, ignoré par git. Il contient le ticket, le brief de l'agent, les rapports et les fichiers de statut qu'affichent les tableaux de bord.

## Installer sur macOS

devaim fonctionne sur macOS avec une puce Apple. Téléchargez le `-arm64.dmg` de la [dernière version](https://github.com/JaysonGalante/devaim/releases/latest), ouvrez-le, faites glisser **devaim** dans **Applications**, puis ouvrez-le depuis ce dossier. devaim n'est pas notarisé par Apple, donc la première fois, macOS indique qu'il ne peut pas vérifier l'app :

1. Cliquez sur **Terminé**.
2. Ouvrez **Réglages Système → Confidentialité et sécurité**, faites défiler jusqu'à **Sécurité** et cliquez sur **Ouvrir quand même** à côté du message sur devaim.
3. macOS redemande : cliquez sur **Ouvrir quand même**, puis saisissez votre mot de passe.

**Ouvrir quand même** reste proposé environ une heure après votre tentative d'ouverture. Après une mise à jour, macOS peut demander votre mot de passe pour que devaim lise ses jetons enregistrés : cliquez sur **Toujours autoriser**.

Si macOS indique que devaim est endommagé (v0.2.0 et versions antérieures), fermez le message sans placer devaim dans la corbeille, lancez cette commande dans le Terminal, puis rouvrez devaim. Elle retire l'indicateur de téléchargement de devaim uniquement.

```sh
xattr -dr com.apple.quarantine /Applications/devaim.app
```

## Installer sur Ubuntu

devaim fonctionne sur Ubuntu 24.04 (x64). Installez le `.deb` de la [dernière version](https://github.com/JaysonGalante/devaim/releases/latest) avec `sudo apt install ./devaim_<version>_amd64.deb`. devaim garde vos jetons dans le trousseau du système : GNOME Keyring ou KWallet doit être installé et déverrouillé. La Google Cloud CLI s'installe avec snap et Ollama avec son script officiel : les deux demandent votre mot de passe dans le terminal.
