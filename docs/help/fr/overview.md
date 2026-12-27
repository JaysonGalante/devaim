# Vue d'ensemble

La **Vue d'ensemble** montre tous vos projets sur un seul écran, selon ce que vous avez à y faire. Elle suit toute seule les agents, la CI et les revues.

## L'ouvrir

Cliquez sur la maison en bas de la barre latérale. Le nombre affiché dessus dit combien de projets demandent votre attention.

devaim s'ouvre sur l'écran que vous avez vu en dernier. Il s'ouvre sur la Vue d'ensemble la première fois, et quand le projet que vous avez vu en dernier n'existe plus. Quand vous supprimez le projet ouvert, la Vue d'ensemble prend sa place.

## Les trois groupes

| Groupe                      | Ce qu'il contient                                                                                                                   |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| **Demande votre attention** | Les projets qui vous attendent : une question, un échec ou une réponse à lire.                                                      |
| **L'agent travaille**       | Les projets dont l'installation, l'agent ou une revue est en cours. Vous n'avez encore rien à faire, même quand la CI est en échec. |
| **Prêt / En revue**         | Les autres : une pull request en revue, un agent au repos ou un travail déjà fusionné.                                              |

## Ce qui demande votre attention

Chacun de ces projets a un bouton, qui l'ouvre là où vous agissez :

| Le projet dit               | Son bouton               | Ce qu'il ouvre                                   |
| --------------------------- | ------------------------ | ------------------------------------------------ |
| **Vous attend**             | **Répondre**             | Le terminal **Agent**                            |
| **Une revue vous attend**   | **Répondre**             | L'onglet **Revue**, sur cette revue              |
| **Échec de l'installation** | **Voir l'installation**  | Le terminal **Installation**                     |
| **Échec de l'agent**        | **Voir l'erreur**        | Le terminal **Agent**                            |
| **CI en échec**             | **Voir l'échec**         | L'onglet **Modifications**, sur cette branche    |
| **Modifications demandées** | **Lire la revue**        | L'onglet **Modifications**, sur cette branche    |
| **Investigation terminée**  | **Choisir un correctif** | Le **tableau de bord** de l'investigation de bug |
| **2 questions ouvertes**    | **Répondre**             | Le **tableau de bord** du projet DRI             |
| **L'agent a terminé**       | **Lire la réponse**      | Le terminal **Agent**                            |

Quand plusieurs sont vrais, le projet dit le premier de ce tableau.

## Bon à savoir

- Cliquez n'importe où ailleurs sur un projet pour l'ouvrir comme vous l'avez laissé. **Ouvrir la PR** ouvre sa pull request dans votre navigateur.
- **Tous**, **Bugs**, **DRI**, **Fonctionnalités** et **Libres** choisissent les projets que vous voyez. Le nombre affiché sur la maison les compte toujours tous.
- **L'agent a terminé** disparaît une fois que vous avez vu le projet. devaim doit être l'application au premier plan.
- Une fois sa pull request fusionnée, un projet ne demande plus rien. Il passe à la fin du dernier groupe.
- devaim sait tout de suite ce que font les agents. Il lit git et GitHub chaque minute. La flèche en haut à droite les relit tout de suite.
- L'état des pull requests demande la CLI GitHub, connectée. Quand elle ne peut pas lire GitHub, une ligne dit pourquoi. Sans la CLI GitHub, les projets s'affichent sans leurs pull requests.
