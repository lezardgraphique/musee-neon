# Musée néon
[![Fait avec ❤️, bienveillance & un brin de néon](https://img.shields.io/badge/Fait_avec-%E2%9D%A4%EF%B8%8F%2C_bienveillance_%26_un_brin_de_n%C3%A9on-FF2D95?style=flat-square&labelColor=0D0221)](https://github.com/lezardgraphique)


Musée virtuel en 3D (Three.js) pour exposer mes photos et mes dessins : parquet, cimaises blanc cassé, verrière, projecteurs sur rail, bancs et cartels, avec des touches néon rose et cyan.

## Se déplacer

- Toucher le sol ou un point du plan : on y marche par le chemin le plus court, en contournant les bancs.
- Toucher une œuvre ou son numéro sur le plan : on se place à la bonne distance selon sa taille et le cartel s'affiche.
- Ordinateur : Z/W et S pour avancer et reculer, Q/A et D pour se décaler, flèches gauche/droite pour tourner, Maj pour aller plus vite, molette pour avancer, glisser pour regarder.
- Mobile : manette en bas à gauche, glisser pour regarder.
- Visite guidée : passe d'une œuvre à l'autre toute seule.

## Visiteurs en direct

Les informations géographiques approximatives affichées dans le journal des visites (ville et pays) sont effacées après 30 jours. Le reste du journal continue d'être conservé selon la durée de 13 mois déjà prévue.

Les personnes présentes dans le musée au même moment apparaissent dans la salle et sur le plan. Chaque visiteur a un personnage aux proportions humaines (bras et jambes articulés qui se balancent à la marche, buste, cou, tête ovale avec oreilles, yeux, sourcils, nez et bouche) et à l'apparence variée (teint, coiffure, couleur de cheveux, lunettes, tenue, manches courtes ou longues), tirée au hasard mais stable pendant la visite. Les visiteurs, avec ou sans compte, peuvent créer leur portrait (voir « Portrait d'avatar ») : leur personnage le porte alors comme visage, fondu dans la tête, avec le teint et la couleur de cheveux tirés du portrait. Les compteurs de présence et de visites du jour comptent chaque compte connecté une seule fois, même s'il revient ou ouvre plusieurs onglets. Les visites sans connexion sont toujours comptées par session. Le cartel signale si d'autres regardent la même œuvre. La présence passe par la fonction `netlify/functions/presence.mts` et la base Netlify Database (table `visitors`).

## Formats

Chaque cadre s'adapte au format de l'image (portrait, paysage, carré, panoramique) : photos en grand tirage sous cadre noir fin, dessins plus petits avec large passe-partout et cadre en chêne. Les dimensions affichées sur le cartel en découlent.

## Comptes

Tout le monde peut créer un compte gratuit depuis le bouton « Se connecter » en haut de l'accueil (Netlify Identity). Un lien de confirmation est envoyé par e-mail : le compte n'est actif qu'après avoir cliqué dessus (regarder aussi dans les indésirables). La session est gardée un an sur l'appareil et le jeton se renouvelle tout seul : on reste connecté jusqu'à « Se déconnecter ».

Un compte visiteur permet de noter les œuvres et de laisser des avis signés de son nom (les avis sont réservés aux comptes), et de garder des œuvres favorites (bouton « ♡ Favori » sur le cartel, liste dans « Mon compte »).

## Portrait d'avatar

Dans la fenêtre « Se connecter » / « Mon compte », un visiteur envoie un selfie : une IA (Gemini 3 Pro Image, avec repli sur Nano Banana 3, via Netlify AI Gateway) en tire un portrait photoréaliste dans une galerie d'art néon (« Photorealistic close-up portrait of the person from the reference photo inside a dark contemporary neon art museum gallery »). Son avatar porte la tête de ce portrait comme visage dans la salle (les nouveaux fichiers finissent par `-photo`), et sa pastille sur le plan montre le rendu entier. Ça marche aussi sans compte : le navigateur garde alors un jeton aléatoire (`localStorage`, clé `mn-anon`) qui relie le visiteur à son portrait, et il peut laisser, s'il le veut, un prénom et un e-mail pour l'artiste. La photo d'origine n'est jamais conservée : seul le portrait est gardé dans Netlify Blobs (magasin `portraits`), relié au compte (ou au jeton `anon:…`) dans la table `profiles`. Cinq portraits par jour et par compte ou navigateur au maximum, et six par jour depuis une même connexion sans compte ; le bouton « Retirer » supprime le portrait. Fonctions : `netlify/functions/avatar.mts` (création, suppression, coordonnées facultatives) et `netlify/functions/portrait.mts` (affichage).

## Espace artiste (/admin)

Seule l'artiste peut accrocher des tableaux. À l'inscription ou à la connexion, la fonction `netlify/functions/identity.mts` donne le rôle `admin` au compte de l'adresse de l'artiste (reconnue par son empreinte dans `lib/roles.ts`, l'adresse n'apparaît pas en clair dans le dépôt ; la variable d'environnement `ADMIN_EMAIL` permet d'en ajouter une autre) et le rôle `visiteur` à tous les autres. Le serveur refuse toute action d'administration sans le rôle admin. Comme la confirmation par e-mail est obligatoire, personne d'autre ne peut prendre l'adresse de l'artiste.

Une fois connectée, l'artiste voit le bouton « ＋ Accrocher un tableau » en haut de l'accueil et dans « Mon compte ».

Depuis l'espace artiste :

- **Agrandir le musée** : choisir le nombre d'emplacements par aile ; la salle s'allonge en conséquence (elle grandit aussi toute seule si une aile a plus d'œuvres que d'emplacements).
- **Ajouter une œuvre** : image (redimensionnée à 2400 px max), titre, aile, technique, texte du cartel. Les images sont stockées dans Netlify Blobs, les fiches dans Netlify Database.
- **Gérer les œuvres** : modifier les cartels, changer l'ordre, décrocher.
- **Modérer les avis** : approuver, retirer ou supprimer.
- **Visiteurs venus** : les contacts passés dans le musée — comptes, visiteurs sans compte qui ont créé leur portrait, et personnes qui ont laissé leur e-mail (formulaire Contact, livre d'or) — avec leur portrait (agrandissable), leur e-mail (lien pour écrire), leur nombre de visites, leur dernière venue et s'ils sont dans la salle en ce moment. Bouton « Oublier » pour retirer un contact, export CSV de la liste. Visible de l'artiste seule (table `guests`, remplie par `presence.mts`, `avatar.mts`, `contact.mts` et `guestbook.mts` ; une nouvelle visite est comptée après 30 minutes d'absence ; l'artiste n'y figure pas).
- **Livre d'or** : les mots laissés par les visiteurs, les nouveaux étant signalés ; on peut les supprimer.

## Livre d'or

Le bouton « ✎ Livre d'or » en haut de l'accueil permet à tout visiteur de laisser un mot à l'artiste : signé du nom de son compte s'il est connecté, sinon d'un prénom ou pseudo. Les messages ne sont jamais affichés dans le musée : seule l'artiste les lit dans son espace. Fonction : `netlify/functions/guestbook.mts` (table `guestbook`), avec piège à robots et limites contre l'envoi en rafale.

## Avis des visiteurs

Sur chaque cartel, le bouton « Avis et commentaires » permet aux visiteurs connectés de laisser une note de 1 à 5 étoiles et un commentaire facultatif, signés du nom de leur compte. Les avis restent invisibles tant qu'ils n'ont pas été approuvés dans l'espace artiste ; la note moyenne ne compte que les avis approuvés.

## Œuvres via le dépôt (optionnel)

On peut aussi déposer des images dans `oeuvres/` et les décrire dans `oeuvres.json` :

```json
[
  {
    "fichier": "oeuvres/pluie-sur-pigalle.jpg",
    "titre": "Pluie sur Pigalle",
    "aile": "Photographie",
    "technique": "Photo argentique, 2023",
    "texte": "Reflets d'enseignes sur le pavé mouillé."
  }
]
```

`aile` vaut `Photographie` (mur de gauche) ou `Dessin` (mur de droite). Tant qu'aucune œuvre n'est ajoutée (ni depuis l'espace artiste, ni dans `oeuvres.json`), le musée affiche des œuvres d'exemple.

## Lancer en local

```
netlify dev
```

(Avec un simple `python3 -m http.server`, le musée s'affiche avec les œuvres d'exemple, sans visiteurs en direct, avis ni espace artiste.)
