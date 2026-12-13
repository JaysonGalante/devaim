# Paramètres

| Section                 | Ce que vous y faites                                                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Comptes                 | Vérifier vos comptes Claude Code, GitHub et Google. Ajouter vos jetons Figma, Trello et Confluence.                                                    |
| Fournisseurs de modèles | Connecter Vertex AI avec votre compte Google, vous connecter à ChatGPT, GitHub Copilot ou OpenRouter, ou enregistrer une clé depuis le presse-papiers. |
| Modèles locaux          | Installer et démarrer Ollama, télécharger un modèle, et supprimer ceux que vous n'utilisez plus.                                                       |
| Connecteurs             | Voir les serveurs MCP, en ajouter un, vous connecter à un serveur distant, ou ajouter un connecteur de navigateur.                                     |
| Mémoires                | Lire, modifier, créer et supprimer vos mémoires Claude Code. Les partager avec les agents.                                                             |
| Historique              | Retrouver et supprimer les sessions d'agent.                                                                                                           |
| Notifications           | Choisir les notifications que devaim affiche.                                                                                                          |
| Langue et agents        | La langue de l'application et des agents, le modèle par défaut, et le mode auto des nouveaux projets.                                                  |
| Dépôt                   | Le clone principal, le dossier des worktrees, la branche de base et la commande d'installation.                                                        |
| Import                  | Récupérer votre configuration Claude Code.                                                                                                             |

## Connecter un fournisseur de modèles

![Vertex AI connecté avec une connexion Google, et les autres fournisseurs](../images/fr/settings-providers.png)

### Pas à pas : connecter Vertex AI

Vertex AI donne aux agents Claude et Gemini via le projet Google Cloud de votre entreprise. Vous vous connectez avec votre compte Google : aucune clé à copier, et l'utilisation est facturée à l'entreprise.

1. Ouvrez **Paramètres → Fournisseurs de modèles**.
2. **Installer la Google Cloud CLI.** Si l'étape n'est pas cochée, cliquez sur **Installer avec Homebrew** et attendez la fin de l'installation.
3. **Se connecter avec votre compte Google.** Cliquez sur **Se connecter avec Google**. Votre navigateur s'ouvre : connectez-vous avec votre compte d'entreprise, puis revenez dans devaim.
4. **Choisir le projet Google Cloud.** Saisissez l'**ID du projet** et la **Région** (`global` par défaut), puis cliquez sur **Enregistrer**.
5. La carte affiche **Connecté**. Choisissez un modèle `google-vertex` dans vos projets.

Votre compte doit avoir le rôle Utilisateur Vertex AI sur le projet, et les modèles doivent être activés dans Model Garden. Demandez à votre admin Google Cloud si une étape échoue.

### Les autres fournisseurs

| Fournisseur                                     | Comment le connecter                                                                                                                     |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| ChatGPT, GitHub Copilot                         | Cliquez sur **Se connecter**, puis choisissez le fournisseur dans la liste. Votre navigateur s'ouvre pour vous connecter.                |
| OpenRouter                                      | Cliquez sur **Se connecter avec OpenRouter**. Votre navigateur s'ouvre ; une fois votre accord donné, devaim enregistre la clé.          |
| Claude API, Gemini API, Mistral, Grok, DeepSeek | Cliquez sur **Obtenir une clé** pour ouvrir la page du fournisseur, copiez la clé, puis cliquez sur **Coller la clé du presse-papiers**. |

devaim enregistre les clés dans le trousseau macOS et ne les affiche jamais. **Déconnecter** supprime la clé.

Anthropic n'autorise pas la connexion Claude Pro ou Max dans d'autres outils. Pour utiliser Claude, connectez Vertex AI ou enregistrez une clé d'API Claude.

## Laisser les agents utiliser un navigateur

Claude in Chrome ne fonctionne que dans les applications Claude : les agents OpenCode ne peuvent donc pas l'utiliser. devaim propose à la place deux connecteurs de navigateur.

![Les connecteurs de navigateur recommandés](../images/fr/settings-connectors.png)

1. Ouvrez **Paramètres → Connecteurs**.
2. Sous **Recommandé : contrôle du navigateur**, cliquez sur **Ajouter** à côté de l'un d'eux :
   - **Navigateur (Playwright)** : l'agent ouvre sa propre fenêtre de navigateur. Il n'utilise pas vos connexions : c'est donc le choix sûr pour les tests.
   - **Chrome (DevTools)** : l'agent pilote une fenêtre Chrome et lit la page, la console et le réseau.
3. Redémarrez les agents de vos projets ouverts.

## Notifications

Voir la page **Notifications** de l'aide.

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
