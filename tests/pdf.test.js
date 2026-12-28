// CV PDF lu dans le navigateur : assets/pdf-read.js, avec la vraie bibliothèque PDF.js. Documents fabriqués ici, noms inventés.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const R = (p) => path.join(__dirname, "..", p);
global.DOMMatrix = global.DOMMatrix || class {}; global.Path2D = global.Path2D || class {}; global.ImageData = global.ImageData || class {};      // demandés au chargement, inutiles pour lire du texte
const P = require(R("assets/pdf-read.js")), C = require(R("assets/cv-parse.js"));
const LIB = { lib: R("assets/vendor/pdf-5.4.624.min.js"), worker: R("assets/vendor/pdf.worker-5.4.624.min.js") };

// pages : [[ [x, y (depuis le haut), texte, taille] … ]] ; liens : [[page, x, y, largeur, adresse]]
function pdf(pages, links = []) {
  const obj = ["<</Type/Catalog/Pages 2 0 R>>", "", "<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>"], kids = [];
  pages.forEach((l, n) => {
    const s = l.map(([x, y, t, h = 11]) => `BT /F ${h} Tf ${x} ${842 - y} Td (${t.replace(/[\\()]/g, "\\$&")}) Tj ET`).join("\n"); obj.push(`<</Length ${Buffer.byteLength(s, "latin1")}>>\nstream\n${s}\nendstream`); const body = obj.length;
    const an = links.filter((a) => a[0] === n).map(([, x, y, w, u]) => `<</Type/Annot/Subtype/Link/Rect[${x} ${842 - y - 2} ${x + w} ${842 - y + 9}]/A<</S/URI/URI(${u})>>>>`).join("");
    obj.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F 3 0 R>>>>/Contents ${body} 0 R/Annots[${an}]>>`); kids.push(obj.length + " 0 R");
  });
  obj[1] = `<</Type/Pages/Kids[${kids.join(" ")}]/Count ${kids.length}>>`;
  let out = "%PDF-1.4\n"; const at = obj.map((o, i) => { const a = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return a; }), x = out.length;
  out += `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${at.map((a) => String(a).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<</Size ${obj.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
  return new Uint8Array(Buffer.from(out, "latin1"));
}
const read = async (...a) => (await P.read(pdf(...a), C.hooks, LIB)).filter(Boolean), texts = async (...a) => (await read(...a)).map((l) => l.text);
const pubs = async (...a) => C.parse(C.addLinks((await P.read(pdf(...a), C.hooks, LIB)).map((l) => (l ? l.text : "")).join("\n"), await read(...a)).text, () => false).pubs.map((p) => p.item);

test("références serrées, coupées sur deux lignes et d'une page à l'autre ; en-tête et numéro de page retirés ; lien caché lu", async () => {
  const head = (n) => [[60, 30, "CV de Camille Exemple, 2026", 8], [290, 820, "Page " + n + " / 2", 8]];
  const p1 = [...head(1), [60, 80, "ARTICLES"], [60, 94, "Durand, M. et Martin, P. (2020). Une enquête inventée sur les réunions du lundi dans les équipes"], [60, 108, "de recherche. Revue A, 12(3), 45-67."], [60, 122, "Martin, P. (2019). Un second titre exemplaire. Revue B, 4(1), 2-9."], [60, 136, "Durand, M. (2018). Une référence commencée en bas de la première page et finie sur la suivante,"]];
  const p2 = [...head(2), [60, 80, "ce qui arrive souvent. Revue C, 7(2), 11-19."], [60, 94, "Responsable du master Exemple depuis 2020"]];
  const l = await pubs([p1, p2], [[0, 60, 122, 200, "https://doi.org/10.1000/abc.2"]]);
  assert.deepEqual(l.map((i) => [i.title, i.publication, i.articlePages, i.doi]), [["Une enquête inventée sur les réunions du lundi dans les équipes de recherche", "Revue A", "45-67", ""], ["Un second titre exemplaire", "Revue B", "2-9", "10.1000/abc.2"], ["Une référence commencée en bas de la première page et finie sur la suivante, ce qui arrive souvent", "Revue C", "11-19", ""]]);
  assert.ok(!(await texts([p1, p2])).some((t) => /Page \d|CV de Camille/.test(t)));
});

test("deux colonnes : chacune est lue en entier avant l'autre", async () => {
  const col = (x, w) => Array.from({ length: 4 }, (_, i) => [[x, 100 + i * 40, `Durand, M. (201${i}). Titre ${w} numéro`], [x, 114 + i * 40, `${i} assez long. Revue ${w}, ${i + 1}(1), 2-9.`]]).flat();
  const t = await pubs([[[60, 60, "Travaux de Camille Exemple, professeure des universités, présentés sur deux colonnes de texte"], ...col(60, "gauche"), ...col(320, "droite")]]);
  assert.deepEqual(t.map((i) => i.title), ["gauche", "droite"].flatMap((w) => [0, 1, 2, 3].map((i) => `Titre ${w} numéro ${i} assez long`)));
});

test("tableaux : année dans la première colonne, classement dans la dernière", async () => {
  const row = (y, year, t, u) => [[60, y, year], [110, y, `Durand M., « ${t} »,`], [500, y, "FNEGE 3"], [110, y + 14, `Revue A, vol. ${u}, n° 1, pp. 5-19`]];
  const l = await pubs([[...row(80, "2020", "Premier titre inventé", 8), ...row(112, "2019", "Deuxième titre inventé", 7), ...row(144, "2017", "Troisième titre inventé", 5)]]);
  assert.deepEqual(l.map((i) => [i.date, i.title, i.publication, i.articlePages]), [["2020", "Premier titre inventé", "Revue A", "5-19"], ["2019", "Deuxième titre inventé", "Revue A", "5-19"], ["2017", "Troisième titre inventé", "Revue A", "5-19"]]);
});

test("mots coupés en fin de ligne : césure retirée si le document en est plein, trait d'union gardé sinon", () => {
  const page = (l) => [{ links: [], items: l.map((s, i) => ({ s, x: 60, y: 100 + i * 14, w: 400, h: 11 })) }];
  const full = P.layout(page(["Durand, M. (2020). Une organi-", "sation inventée, un rituel hebdoma-", "daire et une approche socio-", "économique des équi-", "pes. Revue A, 1(1), 2-", "9."]), C.hooks)[0].text;
  assert.equal(full, "Durand, M. (2020). Une organisation inventée, un rituel hebdomadaire et une approche socio-économique des équipes. Revue A, 1(1), 2-9.");
  assert.match(P.layout(page(["Durand, M. (2020). La recherche-", "action inventée. Revue A, 1(1), 2-9."]), C.hooks)[0].text, /recherche-action inventée/);
});

test("refus expliqués : page numérisée, fichier abîmé, document trop long", async () => {
  const code = (b) => P.read(b, C.hooks, LIB).then(() => "lu", (e) => e.code);
  assert.equal(await code(pdf([[]])), "image"); assert.equal(await code(new TextEncoder().encode("%PDF-1.7 abc")), "illisible"); assert.equal(await code(pdf(Array.from({ length: 81 }, () => [[60, 60, "Texte"]]))), "taille");
});
