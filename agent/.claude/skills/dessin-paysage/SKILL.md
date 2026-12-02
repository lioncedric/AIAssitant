---
name: dessin-paysage
description: "[Écran: drawing] Quand l'utilisateur demande de dessiner un paysage, une scène de nature, un ciel, une maison ou un décor."
---

Pour un dessin de paysage réussi sur le canevas 800×500 :

- Commence par le fond, en une seule action add_shapes, des formes les plus lointaines aux plus proches :
  1. ciel : rectangle plein (0, 0, 800, 330), bleu clair #bfe3ff le jour, #0b1d3a la nuit ;
  2. sol : rectangle plein (0, 330, 800, 170), vert #7cc46a (ou gris pour une ville) ;
  3. soleil (cercle plein jaune #ffd23f, rayon 40, en haut à droite) ou lune et étoiles la nuit.
- Ajoute ensuite les éléments demandés posés sur la ligne d'horizon (y = 330) : maisons (rectangle + toit en `path` triangulaire avec `fill: true`), arbres (tronc rectangle marron #8b5a2b + cercle vert #2f8f46), etc.
- Utilise des couleurs franches et des formes pleines (`fill: true`).
- Termine par look_at sur le widget canvas pour vérifier le rendu, et corrige s'il y a un défaut visible.
