// CV Word (.docx) lu dans le navigateur : assets/docx-read.js. Archives fabriquées ici, noms inventés.
const test = require("node:test");
const assert = require("node:assert/strict");
const zlib = require("node:zlib");
const path = require("path");
const R = (p) => path.join(__dirname, "..", p);
const D = require(R("assets/docx-read.js")), C = require(R("assets/cv-parse.js"));

// archive ZIP minimale ; stored : sans compression
function zip(files, o = {}) {
  const parts = [], dir = []; let at = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.from(content), data = o.stored ? raw : zlib.deflateRawSync(raw), n = Buffer.from(name), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(o.stored ? 0 : 8, 8); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(o.locked ? 1 : 0, 8); c.writeUInt16LE(o.stored ? 0 : 8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, data); dir.push(c, n); at += 30 + n.length + data.length;
  }
  const d = Buffer.concat(dir), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(dir.length / 2, 8); e.writeUInt16LE(dir.length / 2, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, d, e]));
}
const t = (s) => `<w:r><w:t xml:space="preserve">${s}</w:t></w:r>`, p = (inner, style) => `<w:p w:rsidR="1">${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}${inner}</w:p>`;
const doc = (body, links = {}) => ({ "[Content_Types].xml": "<Types/>", "word/document.xml": `<?xml version="1.0"?><w:document><w:body>${body}</w:body></w:document>`,
  "word/_rels/document.xml.rels": `<Relationships>${Object.entries(links).map(([id, u]) => `<Relationship Id="${id}" Type="x/hyperlink" Target="${u}" TargetMode="External"/>`).join("")}<Relationship Id="rIdS" Target="styles.xml"/></Relationships>` });
const lines = async (body, links, o) => (await D.read(zip(doc(body, links), o))).filter(Boolean).map((l) => l.text);
const REF = "Durand M. (2020). Un article exemplaire. Revue A, 12(3), 4-9.";

test("nature du fichier reconnue à son contenu, pas à son nom", () => {
  assert.equal(D.kind(zip(doc(""))), "docx"); assert.equal(D.kind(zip({ "xl/workbook.xml": "" })), "zip"); assert.equal(D.kind(new TextEncoder().encode("%PDF-1.7")), "pdf");
  assert.equal(D.kind(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1])), "doc"); assert.equal(D.kind(new TextEncoder().encode("type;titre")), ""); assert.equal(D.kind(new Uint8Array(0)), ""); assert.equal(D.kind(new TextEncoder().encode("PKabc")), "zip");
});

test("texte : morceaux recollés, entités, tabulations, retours à la ligne, tirets", async () => {
  assert.deepEqual(await lines(p(t("Durand&#160;M. (20") + t("20). L&apos;eau &amp; ") + `<w:r><w:tab/><w:t>l&#xE9;gale</w:t><w:noBreakHyphen/><w:t>type</w:t></w:r>`) + p("") + "<w:p/>" + p(t("Un") + "<w:r><w:br/></w:r>" + t("Deux"))), ["Durand M. (2020). L'eau & légale-type", "Un", "Deux"]);
  assert.deepEqual(await lines(p(t("sans compression")), {}, { stored: true }), ["sans compression"]);
});

test("deux paragraphes ne sont jamais recollés, sauf une référence coupée en deux", async () => {
  const txt = async (b) => (await D.read(zip(doc(b)))).map((x) => (x ? x.text : "")).join("\n"), n = async (b) => C.parse(await txt(b), () => false).pubs.map((x) => x.item);
  const a = await n(p(t("Durand M. (2020). Un article sans point final. Revue des organisations")) + p(t("Prix et distinctions")) + p(t(REF))); assert.deepEqual(a.map((x) => x._raw), ["Durand M. (2020). Un article sans point final. Revue des organisations", REF]);
  const c = await n(p(t("Durand M. (2020). Un article dont le titre est coupé")) + p(t("en deux paragraphes. Revue A, 12(3), 4-")) + p(t("9."))); assert.deepEqual(c.map((x) => [x.title, x.articlePages]), [["Un article dont le titre est coupé en deux paragraphes", "4-9"]]);
});

test("liens : adresse d'un lien et champ HYPERLINK ; rattachés à la bonne ligne", async () => {
  const b = p(t(REF.slice(0, 30)) + `<w:hyperlink r:id="rId9" w:history="1">${t(REF.slice(30))}</w:hyperlink>`) + p(t("Martin P. (2021). Un second article exemplaire. Revue B, 1(1), 2-9. ") + `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> HYPER</w:instrText></w:r><w:r><w:instrText>LINK "https://hal.science/hal-01234567" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${t("HAL")}<w:r><w:fldChar w:fldCharType="end"/></w:r>`)
    + p(`<w:r><w:instrText> ADDIN ZOTERO_ITEM CSL_CITATION {"id":1} </w:instrText></w:r>` + t("Texte"));
  const l = await D.read(zip(doc(b, { rId9: "https://doi.org/10.1000/a?x=1&amp;y=2" }))); assert.deepEqual(l.filter(Boolean).map((x) => x.links), [["https://doi.org/10.1000/a?x=1&y=2"], ["https://hal.science/hal-01234567"], []]);
  const r = C.addLinks(l.map((x) => (x ? x.text : "")).join("\n"), l.filter(Boolean)); assert.equal(r.added, 2);
  const it = C.parse(r.text, () => false).pubs.map((x) => x.item); assert.deepEqual(it.map((x) => [x.doi, x.halId, x.articlePages]), [["10.1000/a", "", "4-9"], ["", "hal-01234567", "2-9"]]);
});

test("ce qui ne compte pas : texte supprimé ou déplacé, copie de secours d'une zone de texte ; le texte de la zone n'est lu qu'une fois", async () => {
  const box = `<w:r><mc:AlternateContent><mc:Choice><w:txbxContent>${p(t("Dans la zone"))}</w:txbxContent></mc:Choice><mc:Fallback><w:txbxContent>${p(t("Dans la zone"))}</w:txbxContent></mc:Fallback></mc:AlternateContent></w:r>`;
  assert.deepEqual(await lines(p(t("Avant ") + `<w:del w:id="1"><w:r><w:delText>effacé</w:delText></w:r></w:del><w:ins w:id="2">${t("ajouté")}</w:ins><w:moveFrom w:id="3">${t("parti")}</w:moveFrom>` + box + t(" après"))), ["Dans la zone", "Avant ajouté après"]);
});

test("rubriques stylées en titre, tableau avec l'année dans sa case", async () => {
  const cell = (x) => `<w:tc><w:tcPr/>${x}</w:tc>`, row = (...c) => `<w:tr>${c.map(cell).join("")}</w:tr>`;
  const b = p(t("Chapitres d’ouvrages"), "Titre2") + p(t("Durand M. (2019), « Un chapitre sans marqueur », Encyclopédie de tout, Dunod, pp. 12-30.")) + p(t("Divers et variétés"), "Heading2")
    + `<w:tbl>${row(p(t("2018")), p(t("Durand M., « Un article dans un tableau », Revue C, vol. 2, n° 1, pp. 3-9")) + p(t("Martin P. (2017). Un autre article déjà daté. Revue D, 1(1), 1-2.")))}${row(p(t("2016 – 2020")), p(t("Responsable de formation")))}</w:tbl>`;
  const l = await D.read(zip(doc(b))), txt = l.map((x) => (x ? x.text : "")).join("\n"); assert.ok(txt.includes("CHAPITRES D’OUVRAGES") && !/^2018$/m.test(txt) && txt.includes("2016 – 2020"));
  assert.deepEqual(C.parse(txt, () => false).pubs.map((x) => [x.item.pubType, x.item.date, x.item.title]), [["bookSection", "2019", "Un chapitre sans marqueur"], ["journalArticle", "2018", "Un article dans un tableau"], ["journalArticle", "2017", "Un autre article déjà daté"]]);
});

test("fichiers abîmés, verrouillés ou piégés : erreur claire, jamais de blocage", async () => {
  const code = async (b) => { try { await D.read(b); return "lu"; } catch (e) { return e.code || "autre"; } };
  assert.equal(await code(zip(doc(p(t("x"))), { locked: true })), "illisible"); assert.equal(await code(zip({ "word/autre.xml": "" })), "illisible"); assert.equal(await code(new Uint8Array(100)), "illisible");
  assert.notEqual(await code(zip(doc(p(t(REF)))).slice(0, 200)), "lu");
  assert.equal(await code(zip(doc(" ".repeat(41e6)))), "taille");
  const t0 = Date.now(); await D.read(zip(doc(p(t("<".repeat(0) + "a".repeat(2e6))) + "<w:p ".repeat(20000)))); assert.ok(Date.now() - t0 < 5000);
});
