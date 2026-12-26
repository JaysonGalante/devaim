# Projet DRI

## Pas à pas : piloter une fonctionnalité

1. **Créez le projet.** Dans **Nouveau projet**, choisissez le ticket ou la carte, puis **Projet DRI**. Collez ensuite l'URL de la page Confluence racine de l'investigation dans **Page racine Confluence**, qui s'affiche sous les types de projet.
2. **Lisez le tableau de bord.** L'agent rédige le résumé de la fonctionnalité, l'état de chaque spécification et les questions en attente de réponse.
3. **Synchronisez Confluence.** Dans **Pages Confluence**, cliquez sur **Synchroniser** pour copier la page et ses sous-pages. L'agent lit la copie.
4. **Vérifiez les maquettes.** Ouvrez l'onglet **Maquettes** pour parcourir les frames Figma, une par une.
5. **Mettez à jour une page.** Cliquez sur une page, puis sur **Modifier**. Quand vous avez fini, cliquez sur **Envoyer vers Confluence** et confirmez.

![Le tableau de bord d'un projet DRI, avec les pages Confluence](../images/fr/dri-dashboard.png)

## Tableau de bord

- **Résumé de la fonctionnalité** : ce que fait la fonctionnalité, et pour qui.
- **Spécifications** : chaque élément de spécification, rempli, partiel ou manquant, avec l'endroit où il est spécifié.
- **Questions en attente de réponse** : les questions ouvertes et qui peut répondre à chacune. Les questions qui ont une réponse sont repliées en dessous.

## Pages Confluence

1. Collez l'URL de la page racine de l'investigation et cliquez sur **Lier la page**. Vous pouvez aussi la donner à la création du projet. Tant que devaim n'a copié aucune page, vous pouvez en lier une autre.
2. devaim copie la page et ses sous-pages dans `.devaim/confluence/`, pour que l'agent puisse les lire. Cliquez sur **Synchroniser** pour rafraîchir la copie.
3. Cliquez sur une page pour la lire, puis sur **Modifier** pour la changer. L'agent peut aussi modifier les pages copiées, quand vous le lui demandez. Si vous changez tous les deux la même page, devaim demande quelle version garder.
4. Une page modifiée affiche **Modifiée**. Cliquez sur **Envoyer vers Confluence** pour la publier. devaim vous demande de confirmer chaque envoi, et n'envoie jamais rien de lui-même.

Si Confluence a une version plus récente d'une page, la page affiche **Conflit** et devaim refuse l'envoi. Cliquez sur **Annuler les modifications locales** pour récupérer la nouvelle version, puis appliquez à nouveau vos modifications.

Si une page avec des modifications locales n'est plus sous la page Confluence liée, elle reste dans la liste et affiche **Retirée**. Cela arrive par exemple quand quelqu'un la supprime ou la déplace. devaim ne peut pas l'envoyer. Copiez le texte que vous voulez garder, puis cliquez sur **Annuler les modifications locales**. Une page sans modification locale sort toute seule de la liste.

Pour ajouter une image, collez-la dans l'éditeur, ou cliquez sur le bouton d'image. Le prochain envoi la publie sur Confluence, avec sa légende :

- La taille que vous donnez à une nouvelle image dans devaim n'est pas envoyée à Confluence, qui affiche l'image à sa propre taille.
- Les images que la page a déjà gardent leur taille et leur alignement sur Confluence.
- L'envoi publie aussi les images PNG, JPEG, GIF et WebP que l'agent ajoute ou redessine. Elles doivent être dans le dossier de la page, `.devaim/confluence/media/<id de la page>/`.

Un envoi remplace la page par votre version. Si la page contient des éléments Confluence que devaim ne sait pas copier, comme des macros ou des liens Jira, la confirmation vous prévient que l'envoi les supprime.

## Maquettes

Quand le ticket ou une page Confluence contient un lien Figma, l'onglet **Maquettes** affiche les frames une par une.

![Les maquettes d'un projet DRI, frame par frame](../images/fr/mockups.png)

- La colonne de gauche liste les frames, regroupées par page Figma.
- Utilisez **←** et **→**, ou les flèches du clavier, pour passer d'une maquette à la suivante.
- **Taille réelle** affiche la frame à 100 %. Pour la faire défiler au clavier, appuyez sur Tab jusqu'à ce que la frame ait le focus, puis utilisez les flèches.
- **Ouvrir dans Figma** ouvre la frame dans Figma.

Ajoutez d'abord votre jeton d'accès personnel Figma dans **Paramètres → Comptes**.
