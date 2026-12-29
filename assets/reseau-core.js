/* Disposition « en réseau » (façon Obsidian) de la page Collaborations. Calcul pur, testable hors navigateur.
   Les points liés s'attirent, tous se repoussent : ceux qui publient ensemble se regroupent.
   Aucun hasard : les mêmes données donnent toujours le même dessin. */
(function (root) {
  'use strict';

  // n : nombre de points ; edges : [{a, b, w}] ; aspect : largeur / hauteur voulue → [{x, y}] (unités libres)
  function layout(n, edges, aspect) {
    const k = Math.sqrt(aspect > 0 ? aspect : 1);
    // départ en spirale : réparti et reproductible
    const P = Array.from({ length: n }, (_, i) => {
      const r = 30 * Math.sqrt(i + 1), t = i * 2.399963;
      return { x: r * Math.cos(t) * k, y: r * Math.sin(t) / k };
    });
    const linked = new Array(n).fill(false);
    edges.forEach((e) => { linked[e.a] = linked[e.b] = true; });
    const ROUNDS = 400, fx = new Float64Array(n), fy = new Float64Array(n);
    for (let it = 0; it < ROUNDS; it++) {
      const step = 14 * (1 - it / ROUNDS) + 0.3;
      for (let i = 0; i < n; i++) {                 // rappel vers le centre, plus fort pour les points sans lien
        const g = linked[i] ? 0.035 : 0.12;
        fx[i] = -P[i].x * g / k; fy[i] = -P[i].y * g * k;
      }
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const x = P[i].x - P[j].x, y = P[i].y - P[j].y, f = 5200 / (x * x + y * y + 1);
        fx[i] += x * f; fy[i] += y * f; fx[j] -= x * f; fy[j] -= y * f;
      }
      edges.forEach((e) => {
        const x = P[e.a].x - P[e.b].x, y = P[e.a].y - P[e.b].y, r = Math.hypot(x, y) + 0.01;
        const f = (r - 75) * 0.04 * Math.sqrt(Math.min(e.w || 1, 3)) / r;
        fx[e.a] -= x * f; fy[e.a] -= y * f; fx[e.b] += x * f; fy[e.b] += y * f;
      });
      for (let i = 0; i < n; i++) {
        const m = Math.hypot(fx[i], fy[i]) + 1e-9, s = Math.min(m, step) / m;
        P[i].x += fx[i] * s; P[i].y += fy[i] * s;
      }
    }
    return P;
  }

  // Place les points calculés dans un cadre de W × H pixels, avec une marge pour les noms
  function fit(P, W, H, mx, my) {
    if (!P.length) return [];
    const xs = P.map((p) => p.x), ys = P.map((p) => p.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const sx = (W - 2 * mx) / ((x1 - x0) || 1), sy = (H - 2 * my) / ((y1 - y0) || 1);
    const s = Math.min(sx, sy), ax = Math.min(sx, s * 1.35), ay = Math.min(sy, s * 1.35);   // léger étirement pour remplir le cadre
    return P.map((p) => ({ x: W / 2 + (p.x - (x0 + x1) / 2) * ax, y: H / 2 + (p.y - (y0 + y1) / 2) * ay }));
  }

  const api = { layout, fit };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Reseau = api;
})(typeof self !== 'undefined' ? self : this);
