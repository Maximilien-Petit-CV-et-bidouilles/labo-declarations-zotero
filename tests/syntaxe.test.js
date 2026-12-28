// Contrôles généraux du site, sans navigateur : syntaxe de tous les scripts, liens internes, liste de secours des chercheurs.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith(".html"));
const scripts = fs.readdirSync(ROOT).filter((f) => f.endsWith(".js")).concat(fs.readdirSync(path.join(ROOT, "assets")).filter((f) => f.endsWith(".js")).map((f) => "assets/" + f));

test("syntaxe : fichiers JavaScript du navigateur", () => {
  assert.ok(scripts.length > 10);
  scripts.forEach((f) => assert.doesNotThrow(() => new vm.Script(read(f), { filename: f }), f));
});

test("syntaxe : scripts intégrés aux pages", () => {
  let n = 0;
  pages.forEach((f) => [...read(f).matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach((m) => { n++; assert.doesNotThrow(() => new vm.Script(m[1], { filename: f }), f); }));
  assert.ok(n > 5);
});

test("pages : les fichiers et pages appelés existent", () => {
  pages.forEach((f) => [...read(f).matchAll(/(?:src|href)="\/([^"#?:]+)["#?]/g)].forEach((m) => {
    if (m[1].startsWith(".netlify/")) return;
    assert.ok(fs.existsSync(path.join(ROOT, m[1])), f + " appelle /" + m[1]);
  }));
});

test("aide : lien au bas de chaque page, et vers le bon pas à pas depuis les formulaires", () => {
  const aide = read("aide.html");
  pages.forEach((f) => assert.ok(read(f).includes('<a href="/aide.html">Aide</a>'), f));
  ["publication", "conference", "import", "cv"].forEach((f) => {
    const m = read(f + ".html").match(/href="\/aide\.html#([a-z]+)"/);
    assert.ok(m && aide.includes(`id="${m[1]}"`), f);
  });
});

test("chercheurs : les deux listes de secours sont identiques", () => {
  const box = {}; vm.createContext(box); vm.runInContext(read("chercheurs.js") + "\n;this.L = CHERCHEURS;", box);
  const seed = JSON.parse(read("netlify/functions/lib/chercheurs-seed.json"));
  assert.deepEqual(Array.from(box.L, (c) => c.nom).sort(), seed.map((c) => c.nom).sort());
});
