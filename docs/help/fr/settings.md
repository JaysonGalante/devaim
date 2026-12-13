# Paramètres

| Section                 | Ce que vous y faites                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Comptes                 | Vérifier vos comptes Claude Code, GitHub et Google. Ajouter vos jetons Figma, Trello et Confluence.                |
| Fournisseurs de modèles | Vous connecter à Claude, ChatGPT, Gemini, GitHub Copilot et d'autres, ou vous en déconnecter.                      |
| Modèles locaux          | Installer et démarrer Ollama, télécharger un modèle, et supprimer ceux que vous n'utilisez plus.                   |
| Connecteurs             | Voir les serveurs MCP, en ajouter un, vous connecter à un serveur distant, ou ajouter un connecteur de navigateur. |
| Mémoires                | Lire, modifier, créer et supprimer vos mémoires Claude Code. Les partager avec les agents.                         |
| Historique              | Retrouver et supprimer les sessions d'agent.                                                                       |
| Langue et agents        | La langue de l'application et des agents, le modèle par défaut, et le mode auto des nouveaux projets.              |
| Dépôt                   | Le clone principal, le dossier des worktrees, la branche de base et la commande d'installation.                    |
| Import                  | Récupérer votre configuration Claude Code.                                                                         |

## Laisser les agents utiliser un navigateur

Claude in Chrome ne fonctionne que dans les applications Claude : les agents OpenCode ne peuvent donc pas l'utiliser. devaim propose à la place deux connecteurs de navigateur.

![Les connecteurs de navigateur recommandés](../images/fr/settings-connectors.png)

1. Ouvrez **Paramètres → Connecteurs**.
2. Sous **Recommandé : contrôle du navigateur**, cliquez sur **Ajouter** à côté de l'un d'eux :
   - **Navigateur (Playwright)** : l'agent ouvre sa propre fenêtre de navigateur. Il n'utilise pas vos connexions : c'est donc le choix sûr pour les tests.
   - **Chrome (DevTools)** : l'agent pilote une fenêtre Chrome et lit la page, la console et le réseau.
3. Redémarrez les agents de vos projets ouverts.

## Langue et agents

![Les paramètres de langue et d'agents](../images/fr/settings-agents.png)

- **Langue de l'application** change la langue de devaim. L'application se recharge tout de suite, et les terminaux continuent de tourner.
- **Langue des agents** est la langue dans laquelle les agents rédigent leurs messages et leurs rapports. Le code, les noms de branches et les commits restent en anglais.
- **Modèle par défaut des nouveaux projets** et **Activer le mode auto dans les nouveaux projets** s'appliquent aux projets que vous créerez ensuite.

## Importer depuis Claude Code

devaim analyse votre configuration Claude Code et liste ce qu'il a trouvé : mémoires, instructions globales, serveurs MCP, permissions de commandes, commandes personnalisées, sous-agents, skills de plugins, effort et mode auto. Cochez ce que vous voulez, puis cliquez sur **Importer les éléments cochés**. devaim ajoute ce qui manque à la configuration globale d'OpenCode et à ses propres paramètres. Il n'écrase jamais l'existant.

## Où sont vos données

- Paramètres, projets et dossiers : `~/Library/Application Support/devaim/`.
- Jetons : chiffrés avec le trousseau macOS.
- Chaque projet : le dossier `.devaim/` de son worktree.
