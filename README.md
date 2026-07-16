# Cartographie critique — Écosystème gauche, intergroupes & conflictualité documentée

Page en ligne : https://bizc0m.github.io/CARTO-EG/

Application HTML interactive (graphe force-directed D3) bâtie sur
`gauche-ecosysteme-intergroupes-v1.json`. Style « Bureau d'Études / carte
systémique » : fond noir + grille, champs signalétiques jaunes, accents rouges
d'alerte, cyan/teal pour les passerelles / coalitions.

## Lancer / déployer

App **statique** — aucun build nécessaire. Servir le dossier tel quel :

```bash
python3 -m http.server 8000   # puis ouvrir http://localhost:8000
```

**Dossier à déployer : ce dossier (`gauche-intergroupes-app/`)**, point d'entrée
`index.html`. Dépendance externe unique : D3 v7 via CDN jsdelivr.

## Structure

| Fichier      | Rôle |
|--------------|------|
| `index.html` | Mise en page (header / filtres / graphe / fiche détail / footer-légende / modal méthode), logo SVG inline, favicon SVG, polices Archivo + Space Mono. |
| `style.css`  | Système visuel Bureau d'Études (tokens couleur, grille, signalétique, accessibilité, responsive). |
| `data.js`    | Copie autonome du JSON source (`window.GAUCHE_DATA`) pour build sans backend. |
| `app.js`     | Logique D3 : simulation force, formes/couleurs par famille, filtres, modes, exports, modal, accessibilité. |

## Encodage visuel

- **Taille du nœud** = `severity` (indice de gravité).
- **Anneau / halo** = `intergroup_proximity` (épaisseur et rayon).
- **Couleur + FORME** = famille (la couleur n'est jamais le seul signal) :
  cyan/cercle = gauche instit. ; ambre/carré = syndicats ; vert/hexagone =
  écologie ; magenta/losange = antifascisme radical ; rouge/triangle-hazard =
  autonome/sabotage ; jaune/triangle = événements/dossiers ; blanc/anneau
  pointillé = intergroupes.
- **Liens** : trait plein = preuve A ; pointillé = preuve C ; **hachuré** =
  non sourcé / inférence de cartographie (force visuelle réduite).

## Fonctionnalités

Graphe pan/zoom + drag + tooltips ; sliders gravité & proximité ; pills preuve
A/B/C ; toggles familles ; recherche texte ; toggle liens non sourcés ; toggle
étiquettes de liens. Fiche détail au clic (indices, barèmes, interprétation,
liens incidents avec badges de preuve, sources cliquables). Sélection de lien
(type / evidence / sources). Bascule **Vue écosystème ↔ Vue risques documentés**
(atténue faible gravité + liens non sourcés). Modal **Méthode & barèmes** (issus
du JSON) avec avertissements juridiques. Exports **JSON / SVG / PNG**.

## Garde-fous juridiques (intégrés à l'app)

- Bandeau permanent + modal : « indices analytiques, non judiciaires »,
  « proximité ≠ culpabilité », « indice de gravité ≠ qualification pénale ».
- Aucun parti institutionnel ni « la gauche » dans son ensemble n'est présenté
  comme violent ; nœuds de faible gravité explicitement signalés (badge).
- Niveaux de preuve A/B/C distingués visuellement et textuellement.
- Liens sans `source_ids` : badge « inférence de cartographie / non sourcé »,
  force réduite.
- Procédures en cours : badge « présomption d'innocence ».

## Mettre à jour les données

Remplacer le contenu de `window.GAUCHE_DATA` dans `data.js` par une version
actualisée du JSON (même schéma : `metadata`, `sources`, `nodes`, `edges`).
Les familles sont déduites de `bloc`/`kind` via `familyOf()` dans `app.js` —
ajuster cette fonction si de nouveaux blocs apparaissent. Aucun rebuild requis.

## Contraintes techniques

- Pas de `localStorage` / `sessionStorage` / `cookies` / `indexedDB`
  (état en mémoire React-less, variables JS uniquement).
- Accessibilité : contraste fort, texte ≥ 10–12 px, focus clavier visible,
  nœuds focusables (`role=button` + `aria-label`), formes en plus de la couleur,
  `prefers-reduced-motion` respecté.

## Limites connues

- Le layout force-directed varie à chaque chargement ; quelques étiquettes
  peuvent se chevaucher sur les zones denses (drag des nœuds pour aérer).
- L'export PNG repose sur le rendu SVG→canvas ; si bloqué par la politique de
  sécurité du contexte, utiliser l'export SVG.
- Corpus volontairement restreint (v1, sources ouvertes 2010–2026).
