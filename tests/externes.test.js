const test = require("node:test");
const assert = require("node:assert");
const C = require("../assets/collab-core.js");

const R = [{ nom: "Alice Durand" }, { nom: "Bob Martin-Leroy" }, { nom: "Karim Saïd" }, { nom: "Khalil Ait Said" }];
const mk = (t, y, a, type = "author") => ({ title: t, date: y, creators: a.map(([f, l]) => ({ creatorType: type, firstName: f, lastName: l })) });
const T = (n) => "Un titre suffisamment long numéro " + n;
const names = (r) => r.list.map((a) => a.name + ":" + a.n);

test("seuil : une personne n'apparaît qu'à partir de 2 publications", () => {
  const items = [mk(T(1), "2023", [["Alice", "Durand"], ["Zoe", "Zed"]]), mk(T(2), "2024", [["Alice", "Durand"], ["Zoe", "Zed"], ["Paul", "Seul"]])];
  assert.deepEqual(names(C.externals(items, R)), ["Zoe Zed:2"]);
  assert.deepEqual(names(C.externals(items, R, { min: 1 })).sort(), ["Paul Seul:1", "Zoe Zed:2"]);
  assert.deepEqual(names(C.externals(items, R, { min: 3 })), []);
});

test("un article et sa communication de même titre ne comptent qu'une fois", () => {
  const items = [mk(T(1), "2023", [["Alice", "Durand"], ["Zoe", "Zed"]]), mk(T(1), "2023", [["Alice", "Durand"], ["Zoe", "Zed"]]), mk(T(2), "2024", [["Alice", "Durand"], ["Zoe", "Zed"]])];
  assert.deepEqual(names(C.externals(items, R)), ["Zoe Zed:2"]);
});

test("notices sans membre du laboratoire ignorées ; les membres ne sont jamais externes", () => {
  const items = [mk(T(1), "2023", [["Zoe", "Zed"], ["X", "Y"]]), mk(T(2), "2023", [["Zoe", "Zed"], ["X", "Y"]]),
    mk(T(3), "2023", [["Alice", "Durand"], ["Bob", "Martin-Leroy"]]), mk(T(4), "2023", [["Alice", "Durand"], ["Bob", "Martin-Leroy"]])];
  assert.deepEqual(names(C.externals(items, R, { min: 1 })), []);
});

test("variantes de signature regroupées ; initiale ambiguë non attribuée", () => {
  const items = [
    mk(T(1), "2023", [["Alice", "Durand"], ["Jean", "Dupont"]]),
    mk(T(2), "2024", [["Alice", "Durand"], ["J.", "Dupont"]]),
    mk(T(3), "2024", [["Alice", "Durand"], ["Jean-Pierre", "Dupont"]]),
    mk(T(4), "2024", [["Bob", "Martin-Leroy"], ["Jean", "Martin"], ["Julie", "Martin"]]),
    mk(T(5), "2024", [["Bob", "Martin-Leroy"], ["J.", "Martin"]]),
  ];
  const r = C.externals(items, R, { min: 1 });
  assert.ok(names(r).includes("Jean-Pierre Dupont:3"));
  assert.ok(names(r).includes("Jean Martin:1") && names(r).includes("Julie Martin:1"));
  assert.deepEqual(r.unresolved.map((u) => u.name), ["J. Martin"]);
});

test("signature ambiguë entre deux membres (K. Said) : jamais externe", () => {
  const items = [mk(T(1), "2023", [["Alice", "Durand"], ["K.", "Said"]]), mk(T(2), "2024", [["Alice", "Durand"], ["K.", "Said"]])];
  assert.deepEqual(names(C.externals(items, R, { min: 1 })), []);
});

test("filtre d'année, exclusion, noms en un seul champ, organismes ignorés", () => {
  const items = [
    mk(T(1), "2023", [["Alice", "Durand"], ["Zoe", "Zed"], ["Ann", "Ancien"]]),
    mk(T(2), "2024", [["Alice", "Durand"], ["Zoe", "Zed"], ["Ann", "Ancien"]]),
    { title: T(3), date: "2024", creators: [{ creatorType: "author", name: "Alice Durand" }, { creatorType: "author", name: "Zed, Zoe" }, { creatorType: "author", name: "OCDE" }] },
  ];
  assert.deepEqual(names(C.externals(items, R)).sort(), ["Ann Ancien:2", "Zoe Zed:3"]);
  assert.deepEqual(names(C.externals(items, R, { exclude: ["Ann Ancien"] })), ["Zoe Zed:3"]);
  assert.deepEqual(names(C.externals(items, R, { year: "2024", min: 2 })), ["Ann Ancien:1"].slice(1).concat(["Zoe Zed:2"]));
  assert.deepEqual(C.externals(items, R, { min: 1 }).list.find((a) => a.name === "Zoe Zed").lab, [{ nom: "Alice Durand", n: 3 }]);
});
