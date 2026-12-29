// Corrections du lot 1 : lecture du bloc [DLAB] en temps linéaire, champ Extra trop long, reprise sur erreur Zotero,
// validation de la liste des chercheurs, identité administrateur. fetch est simulé, aucun appel réseau.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const F = (p) => path.join(__dirname, "..", "netlify", "functions", p);

const { parseFlags, upsertDLAB } = require(F("lib/dlab.js"));
const { sanitizeExtra } = require(F("lib/zotero-item.js"));

test("parseFlags : un bloc plein d'espaces est lu en quelques millisecondes (plus de blocage)", () => {
  for (const n of [3000, 20000]) {
    const t = Date.now();
    const f = parseFlags("[DLAB]\nhal_create: yes\n" + " ".repeat(n) + "\n" + " ".repeat(n) + "x\n[/DLAB]");
    assert.equal(f.hal_create, "yes");
    assert.ok(Date.now() - t < 200, "trop lent pour n=" + n);
  }
});

test("parseFlags : lignes sans deux-points ou à clé vide ignorées, valeur avec deux-points conservée", () => {
  const f = parseFlags("[DLAB]\nsans deux points\n: vide\n  hal_id : https://x.org/a:b  \n[/DLAB]");
  assert.deepEqual(f, { hal_id: "https://x.org/a:b" });
});

test("upsertDLAB : à clé répétée, la modification porte sur la dernière ligne (celle que lit parseFlags)", () => {
  const x = "[DLAB]\nhal_done: no\nhal_create: yes\nhal_done: no\n[/DLAB]";
  assert.equal(parseFlags(upsertDLAB(x, { hal_done: "yes" })).hal_done, "yes");
  assert.equal(parseFlags(upsertDLAB(x, { hal_done: null })).hal_done, undefined);
  assert.equal(parseFlags(upsertDLAB(x, { hal_done: "yes" })).hal_create, "yes");
});

test("Extra trop long : le texte libre est raccourci, jamais la ligne Declarant ni le bloc [DLAB]", () => {
  const bloc = "[DLAB]\nhal_create: yes\ncomms_publish: no\naxes: PICMAP,OCSO\n[/DLAB]";
  const notes = Array.from({ length: 400 }, (_, i) => "note libre numéro " + i).join("\n");   // > 4000 caractères
  const out = sanitizeExtra("Declarant: Jean Dupont\n" + notes + "\n" + bloc, 4000);
  assert.ok(out.length <= 4000, "longueur " + out.length);
  assert.match(out, /^Declarant: Jean Dupont/);
  const f = parseFlags(out);
  assert.equal(f.hal_create, "yes"); assert.equal(f.comms_publish, "no"); assert.equal(f.axes, "PICMAP,OCSO");
});

test("Extra : texte court inchangé, résultat identique avec ou sans plafond", () => {
  const e = "Declarant: A B\nune note\n\n[DLAB]\nhal_create: no\n[/DLAB]";
  assert.equal(sanitizeExtra(e, 4000), sanitizeExtra(e));
});

test("Extra : une note unique plus longue que le plafond est coupée sans toucher au bloc", () => {
  const out = sanitizeExtra("x".repeat(6000) + "\n[DLAB]\nhal_create: yes\n[/DLAB]", 4000);
  assert.ok(out.length <= 4000);
  assert.equal(parseFlags(out).hal_create, "yes");
});

// ── lecture Zotero : reprise sur erreur passagère ──
function zoteroEn(plan) {              // plan : liste de statuts renvoyés tour à tour, puis 200
  let n = 0; const calls = [];
  global.fetch = async (url) => {
    calls.push(String(url)); const st = plan[n++] || 200;
    if (st instanceof Error) throw st;
    const h = (k) => ({ "Total-Results": "2", "Retry-After": "0" }[k] ?? null);
    return st === 200
      ? { ok: true, status: 200, text: async () => JSON.stringify([{ key: "AAAAAAAA", data: { key: "AAAAAAAA" } }, { key: "BBBBBBBB", data: { key: "BBBBBBBB" } }]), headers: { get: h } }
      : { ok: false, status: st, text: async () => "erreur", headers: { get: h } };
  };
  return calls;
}
const cfg = { apiKey: "k", libraryType: "users", libraryId: "1" };

test("lecture Zotero : un 429 puis un 503 passagers sont rattrapés", async () => {
  const { fetchAll } = require(F("lib/zotero-all.js"));
  zoteroEn([429, 503]);
  const r = await fetchAll(cfg);
  assert.equal(r.items.length, 2); assert.equal(r.complete, true);
});

test("lecture Zotero : une coupure réseau passagère est rattrapée", async () => {
  const { fetchAll } = require(F("lib/zotero-all.js"));
  zoteroEn([new Error("reset")]);
  assert.equal((await fetchAll(cfg)).items.length, 2);
});

test("lecture Zotero : une erreur durable finit par remonter, une erreur 403 sans nouvel essai", async () => {
  const { fetchAll } = require(F("lib/zotero-all.js"));
  let calls = zoteroEn([500, 500, 500, 500]);
  await assert.rejects(() => fetchAll(cfg), /Zotero 500/);
  assert.equal(calls.length, 3);
  calls = zoteroEn([403]);
  await assert.rejects(() => fetchAll(cfg), /Zotero 403/);
  assert.equal(calls.length, 1);
});

test("lecture Zotero : filtre de type transmis seulement s'il est demandé", async () => {
  const { fetchAll } = require(F("lib/zotero-all.js"));
  let calls = zoteroEn([]); await fetchAll(cfg);
  assert.ok(!calls[0].includes("itemType"));
  calls = zoteroEn([]); await fetchAll(cfg, { itemType: "book || journalArticle" });
  assert.equal(new URL(calls[0]).searchParams.get("itemType"), "book || journalArticle");
});

// ── liste des chercheurs ──
test("validateList : une fiche invalide avant un doublon de nom donne une erreur lisible, pas un plantage", () => {
  const { validateList } = require(F("lib/chercheurs.js"));
  const r = validateList([{ nom: "X" }, { nom: "Jean Dupont" }, { nom: "Jean Dupont" }]);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((m) => /déjà utilisé par Jean Dupont/.test(m)), r.errors.join(" | "));
});

test("validateList : doublon via une variante, avec une fiche invalide en tête", () => {
  const { validateList } = require(F("lib/chercheurs.js"));
  const r = validateList([{ nom: "Z" }, { nom: "Anne Martin" }, { nom: "Paul Durand", variantes: ["Anne Martin"] }]);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((m) => /Anne Martin/.test(m) && /déjà utilisé/.test(m)));
});

// ── identité administrateur ──
test("administrateur : seule l'adresse du compte compte, pas user_metadata", async () => {
  const { requireUser } = require(F("lib/auth.js"));
  process.env.ADMIN_EMAILS = "admin@labo.fr";
  const ev = { headers: { authorization: "Bearer t" } };
  const ctx = { clientContext: { user: { user_metadata: { email: "admin@labo.fr" } } } };
  const r = await requireUser(ev, ctx);
  assert.ok(r.error, "refusé");
  const ok = await requireUser(ev, { clientContext: { user: { email: "Admin@Labo.fr" } } });
  assert.equal(ok.email, "admin@labo.fr");
});

// ── Audit du 29/12/2026 : texte piégé, faux statut ──
const { parseTex, setTex } = require(F("lib/tex.js"));
const { publicFlags } = require(F("lib/dlab.js"));
const { buildItem } = require(F("lib/zotero-item.js"));
test("champ Extra piégé : lu en quelques millisecondes, à l'envoi comme dans Zotero", () => {
  const vide = " ".repeat(3900);
  for (const x of ["tex.a:" + vide + "x\u2028y", "[DLAB]\nhal_create:" + vide + "x\u2028y\n[/DLAB]", "HAL:" + vide + "!\u2028", vide + "tex.a" + vide]) {
    const t = Date.now(); parseTex(x); setTex(x, { a: "1" }); sanitizeExtra(x, 4000); assert.ok(Date.now() - t < 200, JSON.stringify(x.slice(0, 20)) + " " + (Date.now() - t) + " ms");
  }
  assert.deepEqual(parseTex("tex.x-country:  FR  \ntex.vide:   \nTex.a: b"), { "x-country": "FR" });
});
test("champ Extra : aucun assemblage de marqueurs ne pose un statut réservé au back-office", () => {
  for (const x of ["[DL[/DLAB]AB]\nhal_done: yes\n[/DL[DLAB]AB]", "[DL[DLAB]x[/DLAB]AB]\nhal_done: yes\n[/DLAB]", "[DL[DL[/DLAB]AB]AB]\nhal_done: yes\n[[/DLAB]/DLAB]", "[DLAB]\nhal_create: yes\n[/DLAB]\n[D[DLAB]LAB]\nhal_done: yes\n[/DLAB]"]) {
    const out = sanitizeExtra(x, 4000); assert.equal(parseFlags(out).hal_done, undefined, out); assert.equal(sanitizeExtra(out, 4000), out);
  }
});
test("page Suivi : seules les lignes connues du bloc sont publiées", () => assert.deepEqual(publicFlags("[DLAB]\nhal_create: yes\nmessage: bonjour\ncarbon_kg: 12\n[/DLAB]"), { hal_create: "yes", carbon_kg: "12" }));
test("demi-caractère Unicode : remplacé avant l'enregistrement, même quand la coupe tombe au milieu d'un caractère", () => {
  const it = buildItem({ pubType: "journalArticle", title: "T", authors: [{ lastName: "A" }], abstract: "x".repeat(9999) + "😀", doi: "10.\ud800" }, { clipAbstract: true }).item;
  assert.ok(it.DOI.isWellFormed() && it.abstractNote.isWellFormed()); encodeURI(it.DOI);
});
