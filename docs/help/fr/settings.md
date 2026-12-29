# Paramètres

| Section                 | Ce que vous y faites                                                                                                                                                                                                                                                       |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Comptes                 | Vérifier vos comptes Claude Code, GitHub et Google. Ajouter vos jetons Figma, Trello et Confluence.                                                                                                                                                                        |
| Fournisseurs de modèles | Connecter Vertex AI avec votre compte Google, utiliser votre offre Claude via Claude Code, vous connecter à ChatGPT, GitHub Copilot ou OpenRouter, ou enregistrer une clé depuis le presse-papiers. Désactiver un fournisseur, ou activer les modèles gratuits d'OpenCode. |
| Modèles locaux          | Installer et démarrer Ollama, télécharger un modèle, et supprimer ceux que vous n'utilisez plus.                                                                                                                                                                           |
| Connecteurs             | Voir les serveurs MCP, en ajouter, modifier ou supprimer un dans votre configuration globale d'OpenCode, vous connecter à un serveur distant, ou ajouter un connecteur de navigateur.                                                                                      |
| Mémoires                | Lire, modifier, créer et supprimer vos mémoires devaim. Les partager entre tous les projets et modèles.                                                                                                                                                                    |
| Historique              | Retrouver et supprimer les sessions d'agent.                                                                                                                                                                                                                               |
| Skills                  | Choisir les skills de chaque type de projet, depuis le dépôt, GitHub ou un plugin Claude Code.                                                                                                                                                                             |
| Notifications           | Choisir les notifications que devaim affiche.                                                                                                                                                                                                                              |
| Langue et agents        | La langue de l'application et des agents, le modèle par défaut, et le mode auto des nouveaux projets.                                                                                                                                                                      |
| Apparence               | Le thème de l'application : Système, Sombre ou Clair. Le thème du code dans **Modifications**.                                                                                                                                                                             |
| Dépôts                  | Ajouter, modifier et supprimer des dépôts, choisir celui par défaut, et régler le dossier des worktrees, la branche de base et la commande d'installation de chacun.                                                                                                       |
| Import                  | Récupérer votre configuration Claude Code.                                                                                                                                                                                                                                 |
| À propos                | Voir la version de devaim, rechercher une nouvelle version et l'installer.                                                                                                                                                                                                 |

## Connecter un fournisseur de modèles

![Vertex AI connecté avec une connexion Google, et l'abonnement Claude connecté via Claude Code](../images/fr/settings-providers.png)

### Pas à pas : connecter Vertex AI

Vertex AI donne aux agents Claude et Gemini via le projet Google Cloud de votre entreprise. Vous vous connectez avec votre compte Google : aucune clé à copier, et l'utilisation est facturée à l'entreprise.

1. Ouvrez **Paramètres → Fournisseurs de modèles**.
2. **Installer la Google Cloud CLI.** Si l'étape n'est pas cochée, cliquez sur **Installer** et attendez la fin de l'installation. Sous Linux, l'installation demande votre mot de passe.
3. **Se connecter avec votre compte Google.** Cliquez sur **Se connecter avec Google**. Votre navigateur s'ouvre : connectez-vous avec votre compte d'entreprise, puis revenez dans devaim.
4. **Choisir le projet Google Cloud.** Saisissez l'**ID du projet** et la **Région** (`global` par défaut), puis cliquez sur **Enregistrer**.
5. La carte affiche **Connecté**. Choisissez un modèle `google-vertex` dans vos projets.

Votre compte doit avoir le rôle Utilisateur Vertex AI sur le projet, et les modèles doivent être activés dans Model Garden. Demandez à votre admin Google Cloud si une étape échoue.

### Pas à pas : utiliser votre abonnement Claude

![La carte Abonnement Claude, connectée à Claude Code avec une offre Max](../images/fr/settings-claude-subscription.png)

Avec une offre Claude Pro, Max ou Ultra, les agents utilisent Claude via votre connexion Claude Code. L'utilisation des agents est décomptée des limites de votre offre, comme vos propres sessions Claude Code.

1. Ouvrez **Paramètres → Fournisseurs de modèles**.
2. **Installer Claude Code.** Si l'étape n'est pas cochée, cliquez sur **Installer**. devaim lance l'installateur d'Anthropic, qui place `claude` dans `~/.local/bin`.
3. **Se connecter à Claude Code.** Cliquez sur **Se connecter**. Votre navigateur s'ouvre : connectez-vous avec le compte Claude de votre offre, puis revenez dans devaim. L'étape affiche votre offre, par exemple **Offre Max**.
4. **Connecter les agents à Claude Code.** Cliquez sur **Connecter**. OpenCode vérifie votre connexion et charge les modèles Claude : cela peut prendre une minute.
5. La carte affiche **Connecté**. Choisissez un modèle sous **Abonnement Claude** dans un projet, dans **Paramètres → Langue et agents** ou dans une tâche planifiée.

devaim n'enregistre aucun jeton Claude : la connexion reste dans Claude Code. devaim trouve `claude` dans votre PATH, dans `~/.local/bin` ou dans le dossier global de npm, et donne son chemin à OpenCode. **Déconnecter** empêche les agents d'utiliser votre offre et garde Claude Code connecté. Pour vous déconnecter de Claude Code, cliquez sur **Se déconnecter** dans **Paramètres → Comptes**.

Une clé d'API Claude enregistrée dans devaim ne sert qu'aux modèles de Claude API. Si `ANTHROPIC_API_KEY` ou `ANTHROPIC_AUTH_TOKEN` est défini là où devaim démarre, Claude Code facture cette clé au lieu de votre offre, et la carte l'indique.

### Les autres fournisseurs

| Fournisseur                                     | Comment le connecter                                                                                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| ChatGPT, GitHub Copilot                         | Cliquez sur **Se connecter** : devaim ouvre une fenêtre pour vous connecter via OAuth dans votre navigateur ou saisir une clé d'API.        |
| OpenRouter                                      | Cliquez sur **Se connecter avec OpenRouter**. Votre navigateur s'ouvre ; une fois votre accord donné, devaim enregistre la clé.             |
| Claude API, Gemini API, Mistral, Grok, DeepSeek | Cliquez sur **Saisir une clé** pour entrer ou coller une clé d'API, ou utilisez **Obtenir une clé** et **Coller la clé du presse-papiers**. |

devaim enregistre les clés dans le trousseau du système et ne les affiche jamais. **Déconnecter** supprime la clé.

Une clé d'API Claude est facturée à l'usage. Pour une offre Claude Pro, Max ou Ultra, utilisez plutôt l'abonnement Claude.

### Désactiver un fournisseur

![La carte Claude API désactivée : sa clé reste, et Déconnecter reste utilisable](../images/fr/settings-provider-off.png)

Chaque carte de **Paramètres → Fournisseurs de modèles** a un interrupteur en haut à droite, tout comme la carte **Ollama** de **Paramètres → Modèles locaux**. Désactivez un fournisseur pour que les agents, les revues et les tâches planifiées ne l'utilisent plus, sans perdre sa connexion, sa clé ni son lien avec OpenCode. Réactivez-le pour l'utiliser de nouveau. L'interrupteur s'applique aux agents et aux revues qui démarrent ensuite : cliquez sur **Redémarrer l'agent** dans l'onglet **Agent** d'un projet déjà lancé.

- La carte affiche **Désactivé**, et ses boutons sont estompés, sauf **Déconnecter**.
- Ses modèles quittent les listes **Modèle** : dans les projets, dans **Paramètres → Langue et agents** et dans les tâches planifiées.
- Le modèle par défaut ou une tâche planifiée qui utilise l'un de ses modèles indique « *modèle* est désactivé. Choisissez un autre modèle, ou réactivez _fournisseur_ dans les paramètres ». Dans l'en-tête d'un projet, le modèle a une icône d'avertissement, et son panneau dit la même chose. L'agent d'un tel projet ne démarre pas : choisissez un autre modèle dans l'en-tête du projet, et l'agent démarre dessus. Une exécution planifiée sur un tel modèle ne démarre pas non plus : elle s'affiche en **Échec**, et son **Journal** dit pourquoi.

Une règle `provider.use` dans votre propre config OpenCode, dans la config OpenCode d'un dépôt ou venant de votre organisation l'emporte sur l'interrupteur : OpenCode peut alors encore proposer ce fournisseur aux agents. devaim garde ses modèles hors des listes et garde la clé qu'il a enregistrée pour lui loin d'OpenCode.

**Modèles gratuits d'OpenCode**, en haut de la page, sont désactivés tant que vous ne les activez pas, car ils envoient vos prompts à des tiers. Une fois activés, ils apparaissent dans chaque liste de modèles, même avec un fournisseur connecté, et OpenCode peut en choisir un quand un projet utilise « Par défaut (OpenCode) » : ne les utilisez jamais avec des données de l'entreprise. Tant qu'ils sont désactivés, un projet, le modèle par défaut ou une tâche planifiée sur un modèle gratuit l'indique, comme pour un fournisseur désactivé.

## Laisser les agents utiliser un navigateur

Claude in Chrome ne fonctionne que dans les applications Claude : les agents OpenCode ne peuvent donc pas l'utiliser. devaim propose à la place deux connecteurs de navigateur.

![Les connecteurs de navigateur recommandés](../images/fr/settings-connectors.png)

1. Ouvrez **Paramètres → Connecteurs**.
2. Sous **Recommandé : contrôle du navigateur**, cliquez sur **Ajouter** à côté de l'un d'eux :
   - **Navigateur (Playwright)** : l'agent ouvre sa propre fenêtre de navigateur. Il n'utilise pas vos connexions : c'est donc le choix sûr pour les tests.
   - **Chrome (DevTools)** : l'agent pilote une fenêtre Chrome et lit la page, la console et le réseau.
3. Redémarrez les agents de vos projets ouverts.

### Ajouter, modifier et supprimer des serveurs MCP

Dans **Paramètres → Connecteurs**, **Ajouter un serveur MCP** ajoute une commande locale ou un serveur distant `https://` à votre configuration globale d'OpenCode (`~/.config/opencode/opencode.json` ou `opencode.jsonc`).

- Chaque connecteur défini dans votre configuration globale d'OpenCode dispose de **Modifier** et **Supprimer** dans la liste.
- **Modifier** change le nom du connecteur et sa commande ou son URL tout en conservant ce que le formulaire n'affiche pas : les variables d'environnement, les en-têtes, son état activé/désactivé et toute autre clé, ainsi que le reste du fichier et l'ordre des autres connecteurs.
- **Supprimer** demande confirmation, puis retire le connecteur du fichier. Supprimer un connecteur de navigateur recommandé réaffiche **Ajouter** sous **Recommandé : contrôle du navigateur**.
- Un projet qui avait désactivé un connecteur le garde désactivé après son renommage, et l'oublie une fois supprimé.
- Les connecteurs définis dans Claude Code ou dans le fichier `opencode.json` d'un dépôt n'affichent ni **Modifier** ni **Supprimer**, avec une indication précisant où ils sont définis.
- Si votre configuration globale d'OpenCode contient des commentaires que devaim ne peut pas conserver ou ne peut pas être modifiée, devaim laisse le fichier intact et affiche l'entrée exacte à modifier ou supprimer ainsi que le chemin du fichier.
- Les agents en cours gardent leurs connecteurs actuels : les changements s'appliquent au prochain démarrage d'un agent ou d'une revue.

## Choisir les skills de chaque type de projet

![Les skills de chaque type de projet, avec un skill synchronisé depuis GitHub](../images/fr/settings-skills.png)

devaim donne aux agents quelques skills principaux. Chacun sert **pour le brief**, qui demande à l'agent de le suivre, ou **comme revue**, une revue de l'onglet **Revue** des projets de fonctionnalité.

| Type de projet                  | Skills intégrés pour le brief                   | Skills de revue intégrés                                                           |
| ------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------- |
| Investigation de bug            | `investigation-fundamentals`, `investigate-bug` | Aucun                                                                              |
| Projet DRI                      | `dri-fundamentals`                              | Aucun                                                                              |
| Développement de fonctionnalité | `feature-fundamentals`                          | `functional-review`, `accessibility-check`, `ui-regression-hunt` et `fresh-review` |
| Projet libre                    | Aucun                                           | Aucun                                                                              |

devaim livre une copie de chaque skill intégré, et ces copies changent quand devaim se met à jour :

- Les trois **fundamentals** sont des méthodes tirées d'investigations, de fonctionnalités et de travail de DRI passés.
- `fresh-review` fait relire la pull request par des agents qui n'ont jamais vu le travail : un ingénieur junior et un ingénieur senior, plus un product designer, un architecte et un PM quand le changement en a besoin.
- `investigate-bug`, `functional-review`, `accessibility-check` et `ui-regression-hunt` sont des méthodes pour n'importe quel dépôt et n'importe quel modèle : quand un outil manque, comme un navigateur, ils disent ce qu'ils n'ont pas pu vérifier. Quand le dépôt du projet a sa propre copie dans `.claude/skills/<nom>`, devaim utilise celle-ci à la place.

**Paramètres → Skills** affiche **Livré avec devaim** pour les fundamentals et `fresh-review`.

Un skill intégré ne peut pas être retiré : désactivez-le avec son interrupteur, et réactivez-le quand vous voulez. Un skill désactivé reste dans la liste et sort des briefs et de l'onglet **Revue**. Les skills que vous ajoutez ont **Retirer** à la place.

Un skill que vous ajoutez vient de l'un de ces trois endroits :

- **Le dépôt du projet** : un dossier du worktree du projet, `.claude/skills/<nom>` par défaut.
- **Un dépôt GitHub** : un dossier de n'importe quel dépôt que votre compte `gh` peut lire. devaim le télécharge, et le vérifie au démarrage puis toutes les 6 heures : quand le dossier change, devaim le télécharge à nouveau. **Synchroniser** vérifie tout de suite.
- **Un plugin Claude Code** : un skill d'un plugin installé dans Claude Code.

### Pas à pas : ajouter un skill depuis GitHub

1. Ouvrez **Paramètres → Skills**.
2. Sous le type de projet, ouvrez **Ajouter un skill** et saisissez le **Nom** du skill, par exemple `bug-triage`.
3. Choisissez **Un dépôt GitHub** comme **Source**. Pour un projet de fonctionnalité, choisissez aussi son **Utilisation**.
4. Saisissez le **Dépôt** (`propriétaire/nom`) et le **Dossier** qui contient `SKILL.md`. Laissez la **Branche** vide pour la branche par défaut du dépôt.
5. Cliquez sur **Ajouter**. Le skill affiche **Trouvé** et le commit dont il vient.

Les nouveaux projets reçoivent les skills dans leur brief, et l'onglet **Revue** des projets de fonctionnalité suit les skills de revue tout de suite.

Dans **Paramètres → Skills**, devaim cherche les skills du dépôt dans le clone principal. Chaque projet utilise ceux de son propre worktree : un skill ajouté sur une branche n'apparaît que dans les projets de cette branche.

## Notifications

Voir la page **Notifications** de l'aide.

## Langue et agents

![Les paramètres de langue et d'agents](../images/fr/settings-agents.png)

- **Langue de l'application** change la langue de devaim. L'application se recharge tout de suite, et les agents et les terminaux continuent de tourner.
- **Langue des agents** est la langue dans laquelle les agents rédigent leurs messages et leurs rapports. Le code, les noms de branches et les commits restent en anglais.
- **Modèle par défaut des nouveaux projets** et **Activer le mode auto dans les nouveaux projets** s'appliquent aux projets que vous créerez ensuite.

## Apparence

Choisissez le **Thème** de devaim. Il s'applique tout de suite, aux terminaux et à l'éditeur Markdown aussi.

- **Système** (par défaut) suit le mode clair ou sombre de votre ordinateur, dès qu'il change.
- **Sombre** et **Clair** gardent ce thème, quel que soit le mode de votre ordinateur.

devaim retient votre choix et s'ouvre dans ce thème. Les deux thèmes respectent le contraste WCAG 2.2 AA.

**Thèmes du code** choisit les couleurs du code dans **Modifications** :

- **Auto** (par défaut) suit le thème de devaim.
- devaim fournit 32 thèmes, sombres et clairs, comme Dracula, Nord, Tokyo Night et Solarized. Cliquez sur l'un d'eux pour l'appliquer aussitôt.
- L'aperçu montre le thème sur une petite modification. Sa liste déroulante propose 40 langages et frameworks, avec une recherche. Certaines couleurs n'apparaissent que dans certains langages, comme **Texte** en HTML.
- devaim éclaircit ou assombrit les couleurs qui seraient difficiles à lire. Une couleur peut donc différer un peu du thème d'origine.

Pour modifier un thème, choisissez-le. Sous **Auto**, vous modifiez **Devaim Dark** ou **Devaim Light**, celui qui s'affiche.

1. Sous l'aperçu, cliquez sur une couleur, ou écrivez son code, comme `#1a1b26`. Dans un code à huit chiffres, les deux derniers sont son opacité. **Plus de couleurs** contient les autres. Le fond des numéros de ligne suit **Fond**, jusqu'à ce que vous le changiez.
2. Cliquez sur **Enregistrer**. Jusque-là, seul l'aperçu a vos couleurs, et le thème indique **Non enregistré**. Vous pouvez regarder d'autres thèmes entre-temps, mais vous perdez ces modifications si vous fermez devaim.

- **Annuler les modifications** oublie les couleurs que vous n'avez pas enregistrées.
- **Rétablir l'original** rend à un thème de devaim ses propres couleurs.
- **Nouveau thème** crée un thème à vous. Il part des couleurs affichées.
- **Supprimer le thème** supprime un thème à vous, après votre confirmation. Le code revient à **Auto**.
- **Exporter…** écrit le thème affiché dans un fichier, y compris les couleurs que vous n'avez pas enregistrées. Envoyez-le à quelqu'un, ou gardez-le.
- **Importer…** ajoute le thème d'un tel fichier, et le choisit. Il ne remplace jamais un autre thème : si le nom est pris, le nouveau reçoit un numéro, comme **Nord 2**. devaim dit pourquoi il refuse un fichier.
- Sous une couleur, **Affichée en** donne la couleur que devaim dessine à sa place, pour rester facile à lire.

## Dépôts

Configurez un ou plusieurs dépôts locaux dans **Paramètres → Dépôts**. Chaque entrée définit le chemin du clone principal, le dossier des worktrees, la branche de base et une commande d'installation optionnelle.

- Un dépôt est marqué **Par défaut** et présélectionné dans **Nouveau projet**.
- Cliquez sur **Ajouter un dépôt** pour ajouter un autre clone, **Modifier** pour ajuster ses paramètres ou **Définir par défaut** pour changer le dépôt par défaut.
- devaim refuse de retirer le dépôt par défaut ou un dépôt encore utilisé par un projet, et explique pourquoi.

## Importer depuis Claude Code

devaim analyse votre configuration Claude Code et liste ce qu'il a trouvé : mémoires, instructions globales, serveurs MCP, permissions de commandes, commandes personnalisées, sous-agents, skills de plugins, effort et mode auto. Cochez ce que vous voulez, puis cliquez sur **Importer les éléments cochés**. devaim copie les mémoires manquantes dans son propre dossier de mémoires (sans modifier les fichiers de Claude Code) et ajoute ce qui manque à la configuration globale d'OpenCode et à ses propres paramètres. Il n'écrase jamais l'existant, et la configuration reste lisible par OpenCode 1.

## À propos et mises à jour

![Paramètres → À propos avec une nouvelle version, ses nouveautés et Télécharger et installer](../images/fr/settings-about.png)

**Paramètres → À propos** affiche la version de devaim que vous utilisez. devaim recherche une nouvelle version au démarrage puis une fois par jour, avec la connexion de votre CLI GitHub (`gh`). Quand il en trouve une, une notification vous prévient : cliquez dessus pour ouvrir **Paramètres → À propos**.

1. Ouvrez **Paramètres → À propos**. **Vérifier** vérifie tout de suite.
2. Quand une nouvelle version est disponible, lisez ses nouveautés sous son numéro.
3. Cliquez sur **Télécharger et installer**. devaim télécharge le programme d'installation de votre système, vérifie sa taille, puis l'ouvre : le DMG sous macOS, le `.deb` sous Ubuntu.
4. Installez-le, puis redémarrez devaim. Quand devaim tourne en AppImage, il affiche la nouvelle AppImage dans son dossier à la place : remplacez votre AppImage de devaim par celle-ci, puis redémarrez devaim.

Désactivez **Rechercher les mises à jour automatiquement** pour arrêter les vérifications au démarrage et chaque jour. **Vérifier** marche toujours.

devaim lit ses versions avec la CLI GitHub : la vérification a donc besoin de `gh`, connecté à un compte. Quand `gh` manque ou n'est pas connecté, ou quand votre compte ne peut pas lire le dépôt, **Paramètres → À propos** le dit, sans notification d'erreur.

## Où sont vos données

- Paramètres, projets, dossiers et mémoires : `~/Library/Application Support/devaim/` sous macOS, `~/.config/devaim/` sous Linux (les mémoires sont dans le sous-dossier `memories/`).
- Le journal des erreurs : le sous-dossier `logs/` du même dossier. **Aide → Ouvrir le dossier du journal** l'affiche.
- Jetons : chiffrés avec le trousseau du système (le trousseau macOS, ou GNOME Keyring ou KWallet sous Linux).
- Chaque projet : le dossier `.devaim/` de son worktree.
