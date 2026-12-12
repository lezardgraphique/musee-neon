# Musée néon

Musée virtuel en 3D (Three.js) pour exposer mes photos et mes dessins dans un univers néon rose et cyan.

## Se déplacer

- Toucher le sol : on y marche en douceur.
- Toucher une œuvre ou son numéro sur le plan : on s'en approche et le cartel s'affiche.
- Manette en bas à gauche (mobile), flèches ou ZQSD (ordinateur), glisser pour regarder.
- Visite guidée : passe d'une œuvre à l'autre toute seule.

## Ajouter des œuvres de façon permanente

1. Déposer les images dans le dossier `oeuvres/` (JPEG, PNG ou WebP, 2000 px de large maximum conseillé).
2. Les décrire dans `oeuvres.json` :

```json
[
  {
    "fichier": "oeuvres/pluie-sur-pigalle.jpg",
    "titre": "Pluie sur Pigalle",
    "aile": "Photographie",
    "technique": "Photo argentique, 2023",
    "texte": "Reflets d'enseignes sur le pavé mouillé."
  },
  {
    "fichier": "oeuvres/lezard-electrique.png",
    "titre": "Lézard électrique",
    "aile": "Dessin",
    "technique": "Encre et feutre fluo, 2024",
    "texte": "Étude de personnage, trait continu."
  }
]
```

`aile` vaut `Photographie` (mur de gauche) ou `Dessin` (mur de droite). Le hall s'allonge tout seul selon le nombre d'œuvres. Tant que `oeuvres.json` est vide, le musée affiche des œuvres d'exemple.

## Images ajoutées depuis la page

Le bouton « Ajouter mes images » garde les images dans le navigateur de l'appareil (IndexedDB) : elles restent après fermeture, mais ne sont visibles que sur cet appareil. Pour qu'elles soient vues par tout le monde, les mettre dans `oeuvres/`.

## Lancer en local

La page charge `oeuvres.json`, il faut donc un petit serveur :

```
python3 -m http.server
```

puis ouvrir http://localhost:8000.
