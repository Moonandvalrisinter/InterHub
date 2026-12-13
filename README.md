# InterHub

InterHub est un lanceur Windows pour InterMusic et InterMovies. Son interface utilise une barre latérale compacte, une fiche immersive par application et un accent couleur distinct pour chaque univers.

## Utilisation

Installez les dépendances puis démarrez le hub :

```sh
npm install
npm start
```

Le hub repère InterMusic dans son dossier d’installation Windows et les versions locales prêtes à démarrer placées à côté du dossier `InterHub`. Utilisez l’icône de recherche dans la barre latérale, ou l’onglet **Détails**, pour localiser une autre installation.

Les applications lancées par InterHub peuvent être arrêtées depuis leur fiche. La désinstallation demande confirmation : InterMusic utilise son propre désinstalleur Windows ; pour une application portable ajoutée manuellement, seul le fichier `.exe` sélectionné est supprimé. Les données personnelles restent conservées.

Pour créer la version portable d’InterHub :

```sh
npm run dist
```

Les fichiers des polices Boska et Synonym ne sont pas inclus dans ce dépôt public, car leur licence interdit leur redistribution. Sans ces fichiers, l’interface utilise les polices de secours déclarées dans la feuille de style. JetBrains Mono est inclus sous licence SIL Open Font License.
