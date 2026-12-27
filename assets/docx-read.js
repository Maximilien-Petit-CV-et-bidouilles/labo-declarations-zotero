/* Lecture d'un CV Word (.docx) dans le navigateur, sans bibliothèque : le fichier n'est ni envoyé, ni conservé.
   Un .docx est une archive ZIP ; on n'en lit que le texte (word/document.xml) et les adresses des liens (document.xml.rels).
   DocxRead.kind(octets) → 'docx' | 'doc' | 'pdf' | 'zip' | ''   ;   DocxRead.read(octets) → Promise<[{ text, links:[adresse] } | null]> (null : ligne vide entre deux paragraphes) */
(function (root) {
  'use strict';
  const MAX_XML = 40e6;                                 // taille du texte décompressé : au-delà, archive piégée ou document hors sujet
  const fail = (code) => Object.assign(new Error(code), { code });
  const starts = (b, s) => [...s].every((c, i) => b[i] === c.charCodeAt(0));

  function kind(b) {
    if (starts(b, '%PDF')) return 'pdf';
    if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return 'doc';      // ancien .doc, ou .docx protégé par un mot de passe
    if (!starts(b, 'PK')) return '';
    try { return entries(b).some((e) => /^word\/document\d*\.xml$/.test(e.name)) ? 'docx' : 'zip'; } catch (_) { return 'zip'; }
  }

  // ── archive ──
  function entries(b) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out = []; let e = b.length - 22;
    while (e >= 0 && e > b.length - 66000 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0 || v.getUint32(e, true) !== 0x06054b50) throw fail('illisible');
    let p = v.getUint32(e + 16, true);
    for (let n = v.getUint16(e + 10, true); n > 0 && p + 46 <= b.length && v.getUint32(p, true) === 0x02014b50; n--) {
      const len = v.getUint16(p + 28, true), name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + len));
      out.push({ name, flags: v.getUint16(p + 8, true), method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) });
      p += 46 + len + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return out;
  }
  async function unpack(b, e) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength); if (e.flags & 1 || e.at + 30 > b.length) throw fail('illisible');
    const from = e.at + 30 + v.getUint16(e.at + 26, true) + v.getUint16(e.at + 28, true), data = b.subarray(from, from + e.size);
    if (e.method === 0) return new TextDecoder().decode(data);
    if (e.method !== 8) throw fail('illisible');
    if (typeof DecompressionStream === 'undefined') throw fail('navigateur');
    const r = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), dec = new TextDecoder(); let t = '', n = 0;
    for (;;) { const { done, value } = await r.read(); if (done) break; n += value.length; if (n > MAX_XML) { r.cancel().catch(() => {}); throw fail('taille'); } t += dec.decode(value, { stream: true }); }
    return t + dec.decode();
  }

  // ── texte ──
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const text = (s) => s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (m, h, d, n) => { const c = h ? parseInt(h, 16) : d ? +d : 0; return c ? (c <= 0x10ffff ? String.fromCodePoint(c) : '') : ENT[n] || m; });
  const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`)); return m ? text(m[1]) : ''; };
  const fieldLink = (s) => (text(s).match(/HYPERLINK\s+"([^"]+)"/i) || [])[1] || '';
  // parties sans intérêt : texte supprimé ou déplacé (suivi des modifications), copie de secours des zones de texte
  const SKIP = /^(?:w:del|w:moveFrom|mc:Fallback|w:pPrChange|w:rPrChange)$/;
  const YEAR_CELL = /^\s*(?:19|20)\d\d\s*[.:]?\s*$/, DATED = /\b(?:19|20)\d\d\b/;

  function paragraphs(xml, rels) {
    const out = [], stack = []; let cur = null, skip = null, inText = false, instr = '', row = null, cell = 0;
    const line = () => { const l = { text: '', links: [] }; cur.lines.push(l); return l; }, last = () => cur.lines[cur.lines.length - 1];
    const close = () => {
      const p = cur; cur = stack.pop() || null; let l = p.lines.map((x) => ({ text: x.text.replace(/\s+/g, ' ').trim(), links: x.links })).filter((x) => x.text || x.links.length); if (!l.length) return;
      // titre de rubrique : en capitales, il est reconnu comme tel même si son nom ne nous dit rien
      if (/^(?:titre|heading|title)/i.test(p.style) && l.length === 1 && l[0].text.length <= 90 && !DATED.test(l[0].text)) l = [{ ...l[0], text: l[0].text.toUpperCase() }];
      const e = { lines: l, cell }; if (row) row.push(e); out.push(e);
    };
    for (const [tok, slash, name, self] of xml.matchAll(/<(\/?)([\w:]+)(?:\s[^>]*?)?(\/?)>|[^<]+/g)) {
      if (skip) { if (name === skip.name) { if (slash) { if (!--skip.depth) skip = null; } else if (!self) skip.depth++; } continue; }
      if (!name) { if (inText === 't' && cur) last().text += text(tok); else if (inText === 'i') instr += tok; continue; }
      if (!slash && SKIP.test(name)) { if (!self) skip = { name, depth: 1 }; continue; }
      switch (name) {
        case 'w:p': if (slash) { if (cur) close(); } else if (!self) { if (cur) stack.push(cur); cur = { lines: [], style: '' }; line(); } break;
        case 'w:pStyle': if (cur) cur.style = attr(tok, 'w:val'); break;
        case 'w:t': inText = slash || self ? false : 't'; break;
        case 'w:instrText': inText = slash || self ? false : 'i'; if (slash) { const u = fieldLink(instr); if (u && cur) last().links.push(u); if (u) instr = ''; } break;
        case 'w:fldChar': instr = ''; break;
        case 'w:fldSimple': if (!slash && cur) { const u = fieldLink(attr(tok, 'w:instr')); if (u) last().links.push(u); } break;
        case 'w:hyperlink': if (!slash && cur) { const u = rels.get(attr(tok, 'r:id')); if (u) last().links.push(u); } break;
        case 'w:tab': if (cur && !slash) last().text += ' '; break;
        case 'w:br': case 'w:cr': if (cur && !slash) line(); break;
        case 'w:noBreakHyphen': if (cur && !slash) last().text += '-'; break;
        case 'w:tr': if (slash) { if (row) yearOfRow(row, out); row = null; } else if (!self) { row = []; cell = 0; } break;
        case 'w:tc': if (!slash) cell++; break;
        default:
      }
    }
    return out;
  }
  // Tableau « 2019 | Durand M., … » : l'année seule dans sa case est reportée sur les références de la ligne qui n'en ont pas
  function yearOfRow(row, out) {
    const y = row.filter((p) => p.lines.length === 1 && YEAR_CELL.test(p.lines[0].text)); if (y.length !== 1) return;
    const others = row.filter((p) => p.cell !== y[0].cell); if (!others.length) return;
    others.forEach((p) => { const l = p.lines[p.lines.length - 1]; if (!p.lines.some((x) => DATED.test(x.text)) && p.lines.map((x) => x.text).join(' ').length > 30) l.text = l.text.replace(/[\s.,;]+$/, '') + ', ' + y[0].lines[0].text.match(DATED)[0] + '.'; });
    out.splice(out.indexOf(y[0]), 1);
  }

  async function read(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), list = entries(b), doc = list.find((e) => /^word\/document\d*\.xml$/.test(e.name)); if (!doc) throw fail('illisible');
    const rel = list.find((e) => e.name === doc.name.replace(/^word\//, 'word/_rels/') + '.rels'), rels = new Map();
    if (rel) for (const [tag] of (await unpack(b, rel)).matchAll(/<Relationship\s[^>]*>/g)) if (attr(tag, 'TargetMode') === 'External') rels.set(attr(tag, 'Id'), attr(tag, 'Target'));
    // paragraphe commencé par une minuscule sans point avant, ou précédent terminé par une virgule ou un tiret : référence coupée en deux (texte venu d'un PDF), à recoller
    const l = paragraphs(await unpack(b, doc), rels), end = (p) => p.lines[p.lines.length - 1].text, cont = (p, next) => !!next && (/[\d\p{Ll}][,–-]$/u.test(end(p)) || (/^\p{Ll}/u.test(next.lines[0].text) && !/[.!?»”]$/.test(end(p))));
    return l.flatMap((p, i) => (cont(p, l[i + 1]) ? p.lines : [...p.lines, null]));
  }

  const api = { kind, read };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DocxRead = api;
})(typeof window !== 'undefined' ? window : globalThis);
