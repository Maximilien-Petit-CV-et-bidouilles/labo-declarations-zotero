// Import groupé : communications lues dans HAL, mise à l'écart par lot
const test = require("node:test"), assert = require("node:assert/strict"), Module = require("node:module");

test("HAL : une communication garde son colloque ; le public reste à compléter", async () => {
  const old = global.fetch; let asked = "";
  global.fetch = async (u) => { asked = decodeURIComponent(String(u)); return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ response: { docs: [{ halId_s: "hal-01234567", docType_s: "COMM", title_s: ["Une communication"], authFullName_s: ["Zoé Morel"], authFirstName_s: ["Zoé"], authLastName_s: ["Morel"], producedDate_s: "2025-05-12", publicationDate_s: "2025-05-12", conferenceTitle_s: "Colloque inventé", city_s: "Lyon", country_s: "fr", conferenceStartDate_s: "2025-05-12", conferenceEndDate_s: "2025-05-13", audience_s: "2", peerReviewing_s: "1", invitedCommunication_s: "0" }] } }) }; };
  try {
    const { handler } = require("../netlify/functions/hal-notices.js");
    const r = await handler({ httpMethod: "POST", headers: { host: "exemple.fr", origin: "https://exemple.fr" }, body: JSON.stringify({ ids: ["hal-01234567"] }) }), x = JSON.parse(r.body).items[0];
    assert.equal(x.ok, true, r.body); assert.match(asked, /conferenceTitle_s/);
    assert.equal(x.item.pubType, "conferencePaper"); assert.equal(x.item.conferenceName, "Colloque inventé");
    assert.deepEqual(x.item.conf, { city: "Lyon", country: "FR", startDate: "2025-05-12", endDate: "2025-05-13", audience: "", peer: "Yes", invited: "No", proceedings: "" });
  } finally { global.fetch = old; }
});

test("écarter par lot : enregistrement, limite, identifiants vérifiés, panne partielle", async () => {
  const mem = new Map(); let broken = "";
  const store = { setJSON: async (k, v) => { if (broken && k.includes(broken)) throw new Error("x"); mem.set(k, v); }, delete: async (k) => { mem.delete(k); }, list: async () => ({ blobs: [...mem.keys()].filter((k) => k.startsWith("i/")).map((key) => ({ key })) }), get: async (k) => mem.get(k) };
  const load = Module._load, file = require.resolve("../netlify/functions/admin-hal-ignored.js"), jr = require.resolve("../netlify/functions/lib/journal.js"), user = { value: { email: "a@exemple.fr" } };
  Module._load = function (n, ...a) { if (/lib\/blobstore$|^\.\/blobstore$/.test(n)) return { openStore: () => store }; if (/lib\/auth$/.test(n)) return { requireUser: async () => user.value }; return load.call(this, n, ...a); };
  delete require.cache[file]; delete require.cache[jr];
  try {
    const { handler } = require(file), post = async (b) => { const r = await handler({ httpMethod: "POST", headers: {}, body: JSON.stringify(b) }); return [r.statusCode, JSON.parse(r.body)]; }, ign = () => [...mem.keys()].filter((k) => k.startsWith("i/")).length;
    const items = Array.from({ length: 25 }, (_, i) => ({ halId: "hal-010000" + String(i).padStart(2, "0") + "v2", label: "Titre " + i }));
    let [c, b] = await post({ action: "ignore", items }); assert.equal(c, 200); assert.equal(b.done.length, 25); assert.equal(ign(), 25); assert.ok(mem.has("i/hal-01000000"));
    assert.equal([...mem.keys()].filter((k) => k.startsWith("ev/")).length, 25, "une ligne de journal par publication");
    [c, b] = await post({ action: "restore", items }); assert.equal(c, 200); assert.equal(ign(), 0);
    assert.equal((await post({ action: "ignore", items: [...items, { halId: "hal-01999999" }] }))[0], 400); assert.equal((await post({ action: "ignore", items: [] }))[0], 400);
    assert.equal((await post({ action: "ignore", items: [items[0], { halId: "../x" }] }))[0], 400); assert.equal((await post({ action: "x", items }))[0], 400); assert.equal(ign(), 0);
    broken = "hal-01000003"; [c, b] = await post({ action: "ignore", items: items.slice(0, 5) }); assert.equal(c, 200); assert.equal(b.done.length, 4); broken = "";
    assert.deepEqual(await post({ action: "ignore", halId: "ir:abcd1234" }), [200, { ok: true }]);
    user.value = { error: { statusCode: 401, body: "{}" } }; assert.equal((await post({ action: "ignore", items }))[0], 401);
  } finally { Module._load = load; delete require.cache[file]; delete require.cache[jr]; }
});
