# Dépannage

**devaim se ferme tout seul, ou ne marche plus.** devaim écrit les erreurs qu'il n'a pas prévues dans un journal sur votre ordinateur, et ne l'envoie jamais. Pour le lire, cliquez sur **Ouvrir le dossier du journal** en haut de l'**Aide**, dans devaim. `devaim.log` contient les dernières erreurs, et `devaim.old.log` les précédentes.

Lisez le journal avant de le partager :

- devaim retire les clés, les jetons et les mots de passe qu'il reconnaît. Votre dossier personnel devient `~`.
- Les messages de git, de GitHub et d'OpenCode restent. Ils peuvent nommer vos dossiers, vos branches et vos dépôts, avec des mots du titre de vos tickets.

**L'agent utilise un modèle gratuit que je n'ai pas choisi.** Vous avez activé **Modèles gratuits d'OpenCode** dans **Paramètres → Fournisseurs de modèles**, et OpenCode se rabat sur un modèle gratuit quand le modèle choisi n'est pas disponible, ou quand aucun fournisseur n'est connecté. Désactivez-les, ou connectez un fournisseur, puis choisissez le modèle dans l'en-tête du projet.

**Vertex AI répond « permission denied ».** Votre compte doit avoir le rôle Utilisateur Vertex AI sur le projet, et le modèle doit être activé dans Model Garden. Demandez à votre admin Google Cloud.

**Vertex AI ne marche plus au bout d'un moment.** Votre connexion Google a expiré. Dans **Paramètres → Fournisseurs de modèles**, cliquez sur **Se reconnecter** sous **Vertex AI**.

**Connecter échoue sous Abonnement Claude.** La carte indique ce qu'OpenCode a trouvé. Les causes habituelles :

- Claude Code est déconnecté, ou connecté sans offre Claude, par exemple avec une clé d'API : cliquez sur **Se connecter**, puis sur **Connecter**.
- OpenCode n'a pas trouvé `claude` : cliquez sur **Installer**, puis sur **Connecter**.
- OpenCode a mis plus de deux minutes à vérifier la connexion, ce qui peut arriver lors d'un premier démarrage lent : cliquez de nouveau sur **Connecter**.

**L'installation a échoué.** Lisez l'onglet **Installation**, corrigez la cause, puis cliquez sur **Relancer l'installation**. Cliquez sur **Démarrer l'agent quand même**, ou sur **Continuer sans elle** quand l'agent tourne déjà, pour la sauter.

**Trello répond 401.** La clé ou le jeton Trello est faux ou expiré. Créez-en de nouveaux et enregistrez-les dans **Paramètres → Comptes**.

**Confluence refuse un envoi.** La page a changé sur Confluence depuis votre dernière synchronisation. Annulez vos modifications locales, synchronisez, puis appliquez-les à nouveau.

**Les maquettes ne se chargent pas.** Vérifiez votre jeton Figma dans **Paramètres → Comptes**, et que votre compte Figma peut ouvrir le fichier.

**Une revue n'est pas disponible.** Son skill est introuvable. **Paramètres → Skills** montre où devaim le cherche : un skill intégré est livré avec devaim, un skill du dépôt vient avec le dépôt, et un skill GitHub affiche sa dernière vérification. Si un skill intégré affiche **Introuvable**, réinstallez devaim.

**L'agent ne peut pas ouvrir de navigateur.** Ajoutez un connecteur de navigateur dans **Paramètres → Connecteurs**, puis cliquez sur **Redémarrer l'agent** dans l'onglet **Agent**. Le premier démarrage télécharge le connecteur : cela prend une minute.

**L'onglet Agent dit qu'OpenCode n'a plus cette conversation.** Elle a été supprimée en dehors de devaim, par exemple dans OpenCode. Cliquez sur **Nouvelle conversation**, puis sur **Commencer** : l'agent relit le brief du projet.

**Un projet n'apparaît pas dans la barre latérale.** Il est peut-être dans un dossier replié. Cliquez sur le bouton avec les deux flèches à côté de **Projets** pour déplier tous les dossiers.

**L'agent ne voit pas mes mémoires.** Activez **Partager mes mémoires avec les agents** dans **Paramètres → Mémoires**, puis cliquez sur **Redémarrer l'agent** dans l'onglet **Agent**.

**macOS refuse d'ouvrir devaim.** devaim n'est pas notarisé par Apple. Ouvrez **Réglages Système → Confidentialité et sécurité**, cliquez sur **Ouvrir quand même** à côté du message sur devaim, puis confirmez avec votre mot de passe : **Installer sur macOS** dans **Bien démarrer** montre chaque étape. Si macOS indique que devaim est endommagé (v0.2.0 et versions antérieures), lancez `xattr -dr com.apple.quarantine /Applications/devaim.app` dans le Terminal, puis rouvrez devaim.

**Mon OpenCode 1 ne montre pas ce que devaim a fait.** devaim utilise OpenCode 2. OpenCode 1 lit toujours la configuration globale d'OpenCode et liste les sessions de devaim, mais pas les messages écrits par OpenCode 2, ni les connexions faites dans devaim. Passez aussi à OpenCode 2.

**Un modèle de `google-vertex-anthropic` n'est pas disponible.** OpenCode 2 a fusionné ce fournisseur dans `google-vertex`. Au démarrage, devaim déplace les modèles de vos projets, de vos tâches planifiées et de votre configuration globale d'OpenCode. Une session d'agent se déplace aussi quand elle reprend. devaim ne modifie pas une configuration avec des commentaires ni la configuration d'un dépôt : remplacez-y `google-vertex-anthropic/` par `google-vertex/`.

**Un effort est revenu à Par défaut.** OpenCode 2 liste d'autres efforts pour certains modèles. Au démarrage, devaim remet à **Par défaut** un effort que le modèle ne propose plus dans vos projets, vos tâches planifiées et **Paramètres → Langue et agents**, et une session d'agent qui reprend l'abandonne aussi. Choisissez l'un des efforts que la liste **Effort** affiche maintenant.
