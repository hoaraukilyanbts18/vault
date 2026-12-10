# Sumi-Kami — l’encre et la foi

Un *god game* incrémental à cartes. Vous êtes le petit dieu d’un village japonais féodal : vous gagnez la foi des habitants en jouant des cartes qui bénissent, protègent ou punissent, jusqu’à devenir le dieu de tout l’archipel. Esthétique d’encre noir et blanc avec un accent rouge vermillon.

Le jeu suit le *Document de conception – jeu de dieu à cartes* : croyance comme seule monnaie, villageois simulés, 6 paliers qui élargissent la vue, 23 cartes, 5 bêtes sacrées, 3 dieux rivaux, bandits, guerres et guerres saintes.

## Lancer le jeu

Il faut [Node.js](https://nodejs.org) (version 22 ou plus).

**Le plus simple :** double-cliquer sur `Lancer le jeu.bat`. Il installe ce qu’il faut la première fois, lance le jeu et ouvre le navigateur.

Sinon, dans un terminal :

```powershell
npm install
npm run dev
```

Puis ouvrir l’adresse affichée (par défaut http://localhost:5173).

| Commande | Rôle |
| --- | --- |
| `npm run dev` | serveur de développement avec rechargement automatique |
| `npm run build` | vérifie les types puis construit la version finale dans `dist/` |
| `npm run preview` | sert la version construite |
| `npm run sim` | fait jouer un bot sans affichage pour vérifier l’équilibrage (`node scripts/sim.ts 120` pour 120 minutes) |

## Comment jouer

- **Cartes** : cliquez une carte (ou touches `1`, `2`, `3`). Une carte grisée est trop chère ou n’a pas de cible. `R` relance la main.
- **Caméra** : molette ou pincement pour zoomer, glisser pour se déplacer, double-clic pour zoomer, bouton ◎ pour tout voir.
- **Survol d’un village** : sa population, ses croyants, sa foi sincère, sa peur, sa foi rivale et son bonheur.
- **Espace** : pause. Boutons ×1 ×2 ×4 : vitesse.
- La partie est sauvegardée automatiquement dans le navigateur.

## Organisation du code

```
src/
  config.ts   toutes les valeurs d'équilibrage (formules de départ du document)
  types.ts    les types de données (villageois, village, carte, rival...)
  world.ts    création du monde : village de départ, régions de chaque palier, décor
  cards.ts    les 23 cartes et leurs effets
  beasts.ts   les 5 bêtes sacrées
  game.ts     la simulation complète (aucun code d'affichage)
  render.ts   le monde dessiné sur un <canvas> : caméra, villages, villageois, armées
  ui.ts       l'interface HTML : barre d'état, main de cartes, panneaux, fenêtres
  save.ts     sauvegarde dans le localStorage
  main.ts     point d'entrée et boucle de jeu
scripts/
  sim.ts      simulation accélérée avec un bot, pour l'équilibrage
```

La simulation (`game.ts`) est séparée de l’affichage : c’est ce qui permet de la faire tourner dans Node avec `npm run sim`. Elle avance par pas fixes de 0,1 s de jeu ; l’affichage, lui, se redessine à chaque image.

### Formules principales

- Croyance par seconde : `P = M × Σ 0,1 × (s + 1,3 p)` sur tous les villageois.
- Croyant : `s + p ≥ 0,5`. Révolte si la peur moyenne d’un village dépasse 0,5.
- Érosion : −1 % de foi sincère par minute si aucune carte n’a été jouée depuis 1 minute.
- Vol des rivaux (par minute) : `puissance × (1 − bonheur) × s` passe de la foi sincère à la foi rivale.
- Coûts des cartes × 3 à chaque palier.

Les villageois du village de départ sont simulés un par un (machine à états : travailler, prier, dormir, s’agenouiller, fuir, se battre, malade), avec un plafond de 200 sprites. Les autres villages sont calculés en statistiques (population, foi moyenne), comme prévu par le document.

## Choix faits pour les questions ouvertes du document

| Question | Choix retenu (modifiable) |
| --- | --- |
| Tirage des cartes | Remplacement gratuit, seule la relance de la main coûte (10 × palier). |
| Fin de partie | Victoire « Dieu de l’archipel » à 50 000 croyants, puis la partie continue sans fin. |
| Rejouabilité / prestige | Pas encore de prestige ni d’évolution des bêtes (sauf la carpe qui devient dragon). |
| Durée cible | Environ 1 h 30 à 2 h. Le bot d’équilibrage atteint l’archipel en ~70 min en jouant parfaitement. |
| Sauvegarde | Stockage local dans le navigateur (pas de compte). |
| Identité | Nom provisoire « Sumi-Kami » (墨神, « le dieu de l’encre »), titre en lettres occidentales. |

## Écarts avec le document

- **Technique** : Vite + TypeScript + Canvas 2D au lieu de Next.js + PixiJS. Le jeu n’a pas besoin de serveur, et le Canvas suffit largement pour 200 villageois ; on pourra passer à PixiJS si l’on veut plus d’effets. Le build (`dist/`) se déploie tel quel sur Vercel ou GitHub Pages.
- **Ajouts nécessaires au jeu** non détaillés dans le document : croissance naturelle de la population, diffusion de la foi vers les nouveaux villages, épidémies aléatoires, 10 cartes supplémentaires pour les choix de palier (Fête des lanternes, Purification, Oracle, Mur d’esprits…), actions contre les rivaux (exorciser / apprivoiser le yokai, s’allier au kami, coexister avec le temple).
- **Bonus des esprits protecteurs** plafonné à M +0,5 pour éviter qu’une grande guerre ne casse l’équilibre.
- Les sanctuaires ajoutent aussi +0,03 à M chacun (le document cite les sanctuaires parmi les sources de M).
