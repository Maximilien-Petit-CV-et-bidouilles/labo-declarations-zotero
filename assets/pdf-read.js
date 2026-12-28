/* Lecture d'un CV en PDF dans le navigateur : le fichier n'est ni envoyé, ni conservé.
   Un PDF ne contient que des bouts de texte posés sur une page : il faut retrouver les colonnes, les lignes, puis les paragraphes.
   La bibliothèque PDF.js (assets/vendor/) ne se charge que pour un PDF ; tout le reste est fait ici, dans layout(), testable sans elle.
   PdfRead.read(octets, { starts, heading }) → Promise<[{ text, links:[adresse] } | null]>, même forme que DocxRead.read (null : ligne vide entre deux paragraphes)
   starts(texte) : vrai si le texte commence par des auteurs ; heading(texte) : vrai pour un titre de rubrique. Ils séparent deux références que rien d'autre ne sépare */
(function (root) {
  'use strict';
  const LIB = '/assets/vendor/pdf-5.4.624.min.js', WORKER = '/assets/vendor/pdf.worker-5.4.624.min.js', MAX_PAGES = 80;
  const fail = (code) => Object.assign(new Error(code), { code });
  const YEAR = /^(?:19|20)\d\d\s*[.:]?$/, DATED = /(?:19|20)\d\d/;
  const BULLET = /^(?:[•●▪◦‣*–—-]\s|\[\d{1,3}\]\s|\d{1,3}[.)]\s)/;
  const PAGENO = /^[\s–—-]*(?:page\s*)?\d{1,3}(?:\s*(?:\/|sur|of|de)\s*\d{1,3})?[\s–—-]*$/i;

  const at = (list, share) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * share))] : 0; };
  // valeur la plus fréquente, pondérée ; arrondie au demi-point
  const common = (pairs) => { const m = new Map(); pairs.forEach(([v, n]) => { const k = Math.round(v * 2) / 2; m.set(k, (m.get(k) || 0) + n); }); return [...m].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map((x) => x[0])[0] || 0; };

  // Accents posés à part (vieux documents LaTeX) : « Universit´e » → « Université » ; puces des polices de symboles → « • »
  const MARK = { '´': '\u0301', '`': '\u0300', 'ˆ': '\u0302', '¨': '\u0308', '˜': '\u0303', '¸': '\u0327' };
  // Polices LaTeX sans table de caractères : guillemets, tirets et ligatures arrivent sous leur numéro (codage T1)
  const T1 = { '\u0010': '“', '\u0011': '”', '\u0012': '„', '\u0013': '«', '\u0014': '»', '\u0015': '–', '\u0016': '—', '\u0019': 'ı', '\u001b': 'ff', '\u001c': 'fi', '\u001d': 'fl', '\u001e': 'ffi', '\u001f': 'ffl', '≪': '«', '≫': '»' };
  const tidy = (t) => t.replace(/[\u0010-\u001f≪≫]/g, (c) => T1[c] || '').replace(/÷(?=\p{Ll})/gu, 'œ').replace(/([´`ˆ¨˜¸])\s?([A-Za-zı])/g, (m, a, c) => ((c === 'ı' ? 'i' : c) + MARK[a]).normalize('NFC')).normalize('NFC').replace(/[\u0000-\u0008\u200b\ufeff]/g, '').replace(/(\p{Ll})\u2010\s*$/u, '$1\u00ad').replace(/[\u2010\u2011]/g, '-').replace(/\s+/g, ' ').trim()
    .replace(/^[\ue000-\uf8ff§➢➤►▶■□◆❖✓✔→○o](?=\s)/u, '•').replace(/[\ue000-\uf8ff]/g, '').replace(/\b(https?) :\/\//g, '$1://').replace(/^(?:(?:[•–—]|\[\d{1,3}\])\s)+(?=(?:•|\[\d{1,3}\]|\d{1,3}[.)])\s)/, '');      // deux marques de suite : une seule compte

  // ── bouts de texte → lignes ──
  function rows(items) {
    const out = [];
    [...items].sort((a, b) => a.y - b.y || a.x - b.x).forEach((i) => {
      // un exposant (« 3e ») est posé un peu plus haut : il rejoint la ligne qu'il touche
      const r = out.slice(-3).find((l) => Math.abs(l.y - i.y) < 0.45 * Math.max(l.h, i.h)); if (!r) { out.push({ y: i.y, h: i.h, main: i.w, items: [i] }); return; }
      r.items.push(i); if (i.w > r.main && i.h >= r.h * 0.9) { r.y = i.y; r.main = i.w; } r.h = Math.max(r.h, i.h);
    });
    out.forEach((r) => r.items.sort((a, b) => a.x - b.x)); return out.sort((a, b) => a.y - b.y);
  }
  // morceaux d'une ligne séparés par un vrai blanc
  function pieces(r, gap) {
    const out = [];
    r.items.forEach((i) => { const p = out[out.length - 1]; if (p && i.x - p.x1 < gap * r.h) { p.items.push(i); p.x1 = Math.max(p.x1, i.x + i.w); } else out.push({ x0: i.x, x1: i.x + i.w, items: [i] }); });
    return out;
  }
  function textOf(items) {
    let t = '', end = null;
    items.forEach((i) => { if (end !== null && i.x - end > 0.13 * i.h && !/\s$/.test(t) && !/^\s/.test(i.s)) t += ' '; t += i.s; end = i.x + i.w; });
    return tidy(t);
  }

  // En-têtes, pieds de page et numéros de page : première et dernières lignes, répétées d'une page à l'autre
  function withoutMargins(pages) {
    const edge = pages.map((p) => { const r = rows(p.items); return r.map((l, i) => ({ l, t: textOf(l.items), near: i < 2 || i >= r.length - 2 })).filter((x) => x.near); });
    const key = (t) => t.replace(/\d+/g, '#').toLowerCase(), seen = new Map();
    edge.forEach((e) => new Set(e.map((x) => key(x.t))).forEach((k) => seen.set(k, (seen.get(k) || 0) + 1)));
    return pages.map((p, n) => { const out = new Set(edge[n].filter((x) => PAGENO.test(x.t) || (seen.get(key(x.t)) >= Math.max(2, pages.length / 2) && x.t.length < 150)).flatMap((x) => x.l.items)); return { ...p, items: p.items.filter((i) => !out.has(i)) }; });
  }

  // ── colonnes ──
  // Cherche une bande verticale vide, avec du vrai texte de part et d'autre. Une colonne d'années ou de dates est trop étroite : c'est un tableau, laissé tel quel.
  function gutter(list, x0, x1) {
    const w = x1 - x0, segs = list.map((r) => pieces(r, 0.9)); let best = null;
    for (let x = x0 + 0.15 * w; x <= x0 + 0.85 * w; x += 2) {
      const left = [], right = []; let cross = 0;
      segs.forEach((s) => { if (s.some((p) => p.x0 < x - 1 && p.x1 > x + 1)) { cross++; return; } 
        // étendue du texte de chaque côté, mots espacés d'une ligne justifiée compris
        [s.filter((p) => p.x1 <= x + 1), s.filter((p) => p.x1 > x + 1)].forEach((l, k) => { if (l.length) (k ? right : left).push({ x0: l[0].x0, x1: l[l.length - 1].x1 }); });
      });
      if (left.length < 5 || right.length < 5 || cross > 0.3 * list.length) continue;
      if ([left, right].some((l) => at(l.map((p) => p.x1 - p.x0), 0.5) < 0.12 * w)) continue;
      const room = Math.min(...right.map((p) => p.x0)) - Math.max(...left.map((p) => p.x1));
      if (!best || cross < best.cross || (cross === best.cross && room > best.room + 0.5)) best = { x, cross, room };
    }
    return best;
  }
  // → suites de bouts de texte, dans l'ordre de lecture ; une ligne en pleine largeur coupe les colonnes en deux étages
  function columns(items, depth) {
    if (!items.length) return [];
    const list = rows(items), x0 = Math.min(...items.map((i) => i.x)), x1 = Math.max(...items.map((i) => i.x + i.w)), g = depth < 3 && gutter(list, x0, x1); if (!g) return [items];
    const out = []; let l = [], r = [], full = [];
    const flush = () => { [l, r].forEach((c) => out.push(...columns(c, depth + 1))); l = []; r = []; };
    list.forEach((row) => {
      if (pieces(row, 0.9).some((p) => p.x0 < g.x - 1 && p.x1 > g.x + 1)) { flush(); full.push(...row.items); return; }
      if (full.length) { out.push(full); full = []; }
      row.items.forEach((i) => (i.x + i.w / 2 < g.x ? l : r).push(i));
    });
    flush(); if (full.length) out.push(full);
    return out;
  }

  // ── lignes → paragraphes ──
  // Tableaux dont la dernière colonne porte une mention courte (« FNEGE 3 », « 2019 ») → [{ x : son bord gauche, y0, y1 }]
  function lastColumns(list) {
    const p = list.map((r) => ({ y: r.y, p: pieces(r, 0.3) })), m = new Map();
    p.forEach((l) => { const t = l.p[l.p.length - 1]; if (l.p.length < 2 || textOf(t.items).length > 14) return; const k = Math.round(t.x0 / 3); m.set(k, (m.get(k) || []).concat({ x: t.x0, y: l.y })); });
    return [...m.values()].filter((c) => c.length >= 3).map((c) => ({ x: Math.min(...c.map((q) => q.x)) - 1, y0: c[0].y, y1: c[c.length - 1].y }))
      .filter((c) => p.every((l) => l.y < c.y0 || l.y > c.y1 || !l.p.some((q) => q.x0 < c.x && q.x1 > c.x)));
  }
  function linesOf(items, links, begins) {
    const left = Math.min(...items.map((i) => i.x)), all = rows(items), edges = lastColumns(all);
    return all.map((r) => {
      let year = '', p = pieces(r, 0.3);
      if (p.length > 1 && edges.some((c) => r.y >= c.y0 && r.y <= c.y1 && p[p.length - 1].x0 > c.x)) { const t = textOf(p[p.length - 1].items); p = p.slice(0, -1); if (YEAR.test(t)) year = t.match(DATED)[0]; }
      let list = p.flatMap((x) => x.items);
      // « 2020 |  Durand M., … » : l'année seule dans la marge vaut pour les références d'en face
      if (p.length > 1 && p[0].x0 < left + 3 && YEAR.test(textOf(p[0].items)) && ((t) => begins(t) || /^[«“"]/.test(t))(textOf(p.slice(1).flatMap((x) => x.items)))) { year = textOf(p[0].items).match(DATED)[0]; list = p.slice(1).flatMap((x) => x.items); }
      const text = textOf(list), x0 = list[0].x, x1 = Math.max(...list.map((i) => i.x + i.w)), first = text.replace(BULLET, '').split(' ')[0], chars = list.reduce((n, i) => n + i.s.length, 0) || 1;
      return { text, x0, x1, y: r.y, h: r.h, year, alone: p.length === 1 && YEAR.test(text), firstW: (first.length + 1) * list.reduce((n, i) => n + i.w, 0) / chars,
        links: links.filter((a) => a.x1 > x0 + 1 && a.x0 < x1 - 1 && a.y1 > r.y - 0.7 * r.h && a.y0 < r.y).map((a) => a.url) };
    }).filter((l) => l.text);
  }
  const ENDED = /[.!?»”)\]\d]$/, LINKEND = /(?:https?:\/\/|www\.|\b10\.\d{4,9}\/)\S*$/i;
  // premier élément d'un mot composé : le trait d'union de fin de ligne lui appartient
  const PREFIX = /(?:^|[\s('’«“])(?:\p{L}|non|co|ex|re|pré|post|anti|auto|inter|intra|multi|pluri|trans|sous|sur|demi|semi|mi|socio|éco|psycho|techno|politico|micro|macro|méso|self|well|high|low|long|short|peut|est|celui|celle|ceux|celles|lui|elle|eux|elles|soi|nous|vous|moi|toi|a|t|là|ci|vis|mise|savoir|chef|compte|case|cross|decision|policy|evidence|value)-$/iu;

  function layout(pages0, hooks) {
    const begins = (hooks && hooks.starts) || (() => false), heading = (hooks && hooks.heading) || (() => false), pages = withoutMargins(pages0), size = common(pages.flatMap((p) => p.items.map((i) => [i.h, i.s.length])));
    const blocks = pages.flatMap((p) => columns(p.items, 0).map((b) => linesOf(b, p.links || [], begins))).filter((b) => b.length);
    // références numérotées sans point (« 1 Durand M. ») : au moins trois, sinon c'est un nombre au fil du texte
    const numbered = blocks.flat().filter((l) => /^\d{1,3}\s/.test(l.text) && begins(l.text.replace(/^\d{1,3}\s/, ''))); if (numbered.length >= 3) numbered.forEach((l) => { l.text = l.text.replace(/^\d{1,3}\s/, '• '); });
    // coupures en fin de ligne : si le document en est plein, le tiret n'est qu'une césure ; sinon il fait partie du mot
    const all = blocks.flat(), cut = all.filter((l) => /\p{Ll}-$/u.test(l.text)).length, hyphenated = cut >= 3 && cut > 0.03 * all.length;
    const vocab = new Set(all.flatMap((l) => l.text.toLowerCase().match(/[\p{L}-]+/gu) || []));
    const glue = (a, b) => {
      if (LINKEND.test(a) && /[/._-]$/.test(a) && /^[\w(]/.test(b)) return a + b;
      if (!/[\p{L}\d.][-–\u00ad]$/u.test(a)) return a + ' ' + b;
      if (/\u00ad$/.test(a)) return a.slice(0, -1) + b;
      if (!/\p{Ll}-$/u.test(a) || !/^\p{Ll}/u.test(b)) return a + b;
      const w = (a.match(/[\p{L}-]+$/u) || [''])[0].toLowerCase(), n = (b.match(/^[\p{L}-]+/u) || [''])[0].toLowerCase();
      if (vocab.has(w + n)) return a + b; if (vocab.has(w.slice(0, -1) + n)) return a.slice(0, -1) + b;
      return hyphenated && !PREFIX.test(a) ? a.slice(0, -1) + b : a + b;
    };

    const out = []; let cur = null, year = '', yearX = 0;
    const close = () => {
      if (!cur) return; let l = cur.lines;
      // titre de rubrique écrit plus gros : en capitales, il est reconnu comme tel même si son nom ne nous dit rien (comme dans docx-read.js)
      if (l.length === 1 && cur.h > 1.12 * size && l[0].text.length <= 90 && !DATED.test(l[0].text)) l = [{ ...l[0], text: l[0].text.toUpperCase() }];
      if (cur.year && !l.some((x) => DATED.test(x.text)) && l.map((x) => x.text).join(' ').length > 30) { const e = l[l.length - 1]; e.text = e.text.replace(/[\s.,;]+$/, '') + ', ' + cur.year + '.'; }
      out.push(...l, null); cur = null;
    };
    const open = (l) => { close(); cur = { lines: [{ text: l.text, links: [...l.links] }], h: l.h, year: l.year || year, x0: l.x0, n: 1 }; };
    const leftOf = (b) => Math.min(...b.map((l) => l.x0)), edgeOf = (b) => { const e = b.map((l) => l.x1).sort((x, y) => y - x); return e.find((v, i) => e[i + 2] !== undefined && v - e[i + 2] < 4 * size) || e[0]; };
    let prev = null, prevRight = 0;
    blocks.forEach((b) => {
      const steps = b.slice(1).map((l, i) => l.y - b[i].y).filter((d) => d > 0.5 * size), lead = at(steps.filter((d) => d < 2.6 * size), 0.25) || 1.2 * size;
      // bord droit : atteint, à peu de chose près, par au moins trois lignes
      const right = b.length < 6 ? Math.max(edgeOf(b), ...blocks.filter((o) => o.length >= 4 && Math.abs(leftOf(o) - leftOf(b)) < size).map(edgeOf)) : edgeOf(b);      // trop peu de lignes pour en juger : comme le reste du document
      const margin = at(b.map((l) => l.x0), 0.02), refs = b.filter((l) => begins(l.text)), hanging = refs.filter((l) => l.x0 < margin + 3).length >= refs.length / 2;
      b.forEach((l, i) => {
        if (l.year) { year = l.year; yearX = l.x0; } else if (l.alone || l.x0 < yearX - 3) year = '';
        const p = prev, same = i > 0; prev = l; const rightWas = prevRight; prevRight = right;
        if (!cur || !p) { open(l); return; }
        const text = cur.lines.map((x) => x.text).join(' '), last = cur.lines[cur.lines.length - 1], ref = begins(cur.lines[0].text);
        const resized = Math.abs(l.h - cur.h) > 0.12 * cur.h, short = p.x1 + l.firstW < (same ? right : rightWas) - 0.3 * size;      // le mot suivant tenait sur la ligne : la coupure est voulue
        // une référence réduite aux auteurs, à l'année et au titre attend encore sa revue ou son éditeur
        const tail = ref ? text.slice(text.search(DATED) + 4).replace(/^[\s).,:;a-z]+(?=[\p{Lu}«“"])/u, '') : '', whole = !ref || (tail.length < 4 ? !/\(\s*\d{4}[a-z]?\s*\)\s*[.,:]?$/.test(text) : /[.?!»”]\s+\S|,.*\d/.test(tail) || /\d{4}[a-z]?\s*\)?\s*,/.test(text));
        const fresh = begins(l.text) && (whole || /^.{2,300}?[(,.]\s*(?:19|20)\d\d[a-z]?\s*[).,:]/.test(l.text));      // « Revue W, 3(4) » ressemble à un auteur
        const mid = !ENDED.test(text) || /(?:^|\s)(?:\p{Lu}|vol|no?|pp?|dir|eds?|et al)\.$/u.test(text) && !fresh;
        let hard = !!l.year || BULLET.test(l.text) && !(mid && /^[–—\d-]/.test(l.text)) || resized || fresh && !ref || !mid && whole && heading(l.text) && (l.text === l.text.toUpperCase() || l.x1 < right - 0.15 * (right - margin));
        if (!hard && same) hard = l.y - p.y > 1.22 * lead + 0.5 || (hanging ? l.x0 < p.x0 - 3 && l.x0 < margin + 3 && !(cur.n === 1 && mid && !fresh) : l.x0 > p.x0 + 3 && !mid && cur.n > 1);
        if (!hard && !same) hard = fresh ? !mid : !mid && DATED.test(text) && (short && whole || (!ref && /^\p{Lu}/u.test(l.text)));      // changement de page ou de colonne : seul le texte peut dire si la référence continue
        if (!hard && fresh && !mid && DATED.test(text)) hard = true;
        if (hard || (short && !mid && whole)) { open(l); return; }
        cur.n++; if (short && whole && !LINKEND.test(last.text) && !/[-–\u00ad]$/.test(last.text)) { cur.lines.push({ text: l.text, links: [...l.links] }); return; }      // retour à la ligne voulu au milieu d'une phrase : cv-parse.js tranchera
        last.text = glue(last.text, l.text); last.links.push(...l.links.filter((u) => !last.links.includes(u)));
      });
    });
    close(); return out;
  }

  // ── fichier → bouts de texte ──
  let lib = null;
  async function load(o) {
    if (!lib) lib = import(o.lib || LIB).catch((e) => { lib = null; console.error(e); throw fail('module'); });
    const m = await lib; m.GlobalWorkerOptions.workerSrc = o.worker || WORKER; return m;
  }
  async function read(bytes, hooks, o) {
    const P = await load(o || {}), task = P.getDocument({ data: new Uint8Array(bytes).slice(), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, enableXfa: false, stopAtErrors: false, verbosity: 0 }), pages = [];
    try {
      const doc = await task.promise.catch((e) => { throw fail(e && e.name === 'PasswordException' ? 'protege' : 'illisible'); });
      if (doc.numPages > MAX_PAGES) throw fail('taille');
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n), v = page.getViewport({ scale: 1 }), M = v.transform, items = [], links = [];
        const pt = (x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
        let mark = null;
        (await page.getTextContent()).items.forEach((i) => {
          if (!i.str || !i.str.trim()) return; const t = i.transform, dx = M[0] * t[0] + M[2] * t[1], dy = M[1] * t[0] + M[3] * t[1];
          if (dx <= 0 || Math.abs(dy) > 0.1 * dx) return;      // texte vertical ou en biais (filigrane)
          const [x, y] = pt(t[4], t[5]);
          if (/^\s*[´`ˆ¨˜]\s*$/.test(i.str)) { mark = { s: i.str.trim(), x }; return; }      // accent posé au-dessus d'une majuscule : il va avec la lettre suivante
          const s = mark && Math.abs(mark.x - x) < 12 ? mark.s + i.str : i.str; mark = null; items.push({ s, x, y, w: i.width, h: i.height || Math.hypot(t[2], t[3]) || 10 });
        });
        (await page.getAnnotations().catch(() => [])).forEach((a) => { const url = a.url || a.unsafeUrl; if (a.subtype !== 'Link' || !url) return; const [p, q] = [pt(a.rect[0], a.rect[1]), pt(a.rect[2], a.rect[3])]; links.push({ x0: Math.min(p[0], q[0]), x1: Math.max(p[0], q[0]), y0: Math.min(p[1], q[1]), y1: Math.max(p[1], q[1]), url: String(url) }); });
        pages.push({ items, links }); page.cleanup();
      }
    } finally { task.destroy().catch(() => {}); }
    const t = pages.flatMap((p) => p.items.map((i) => i.s)).join(''), good = (t.match(/[\p{Script=Latin}\d\s.,;:()'’«»"-]/gu) || []).length;
    if (t.trim().length < 40 * Math.min(pages.length, 3)) throw fail('image');      // des pages numérisées : aucune lettre à lire
    if (good < 0.6 * t.length) throw fail('police');
    return layout(pages, hooks);
  }

  const api = { read, layout };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PdfRead = api;
})(typeof window !== 'undefined' ? window : globalThis);
