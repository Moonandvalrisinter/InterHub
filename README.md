# InterHub

InterHub est un lanceur Windows pour InterMusic et InterMovies. Son interface utilise une barre latérale compacte, une fiche immersive par application et un accent couleur distinct pour chaque univers.

## Utilisation

Installez les dépendances puis démarrez le hub :

```sh
npm install
npm start
```

Lors de la première configuration, choisissez les applications à installer. Le hub, les applications portables et les installateurs téléchargés sont rangés dans `%LOCALAPPDATA%\InterHub` (`Apps` et `Installers`). Les préférences du hub et les données des applications restent dans leurs dossiers de données utilisateur ; elles ne sont pas supprimées lors d’une désinstallation. Les anciennes installations d’InterMusic sont également détectées.

Les applications lancées par InterHub peuvent être arrêtées depuis leur fiche. La désinstallation demande confirmation : InterMusic utilise son propre désinstalleur Windows ; InterMovies installé dans le dossier du hub est retiré de `Apps` et du menu Démarrer. Les données personnelles restent conservées. Utilisez l’icône de recherche dans la barre latérale, ou l’onglet **Détails**, pour localiser une autre installation.

Pour créer l’installateur Windows d’InterHub :

```sh
npm run dist
```

Les fichiers des polices Boska et Synonym ne sont pas inclus dans ce dépôt public, car leur licence interdit leur redistribution. Sans ces fichiers, l’interface utilise les polices de secours déclarées dans la feuille de style. JetBrains Mono est inclus sous licence SIL Open Font License.
