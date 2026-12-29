// Aide au chercheur : « Puis-je déposer le texte intégral dans HAL ? »
// Information indicative, pas un avis juridique. Cadre : art. L. 533-4 du code de la recherche
// (manuscrit accepté d'un article de revue, délai maximal de 12 mois en SHS, sous conditions)
// + politique de l'éditeur (Open Policy Finder, ex-Sherpa Romeo).
(function () {
  const SHS_MONTHS = 12;
  const MONTHS = { jan: 1, janv: 1, janvier: 1, january: 1, fev: 2, fevr: 2, fevrier: 2, feb: 2, february: 2, mar: 3, mars: 3, march: 3, avr: 4, avril: 4, apr: 4, april: 4, mai: 5, may: 5, juin: 6, jun: 6, june: 6, juil: 7, juillet: 7, jul: 7, july: 7, aout: 8, aug: 8, august: 8, sep: 9, sept: 9, septembre: 9, september: 9, oct: 10, octobre: 10, october: 10, nov: 11, novembre: 11, november: 11, dec: 12, decembre: 12, december: 12 };
  const HAL_PLACES = ["institutional_repository", "any_repository", "any_website", "non_commercial_institutional_repository", "non_commercial_repository", "non_commercial_website"];
  const fmt = (d) => d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const esc = (v) => String(v || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const plus = (d, m) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + m, d.getUTCDate()));

  // Date de publication au plus tard (estimation prudente) à partir du champ « date » de Zotero
  function pubDate(s) {
    s = String(s || "");
    const y = (s.match(/(19|20)\d\d/) || [])[0]; if (!y) return null;
    let m = 0, d = 0;
    const iso = s.match(/(19|20)\d\d[-/](\d{1,2})(?:[-/](\d{1,2}))?/);
    if (iso) { m = +iso[2]; d = +(iso[3] || 0); }
    else {
      const w = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[a-z]+/g) || [];
      const k = w.find((x) => MONTHS[x]); if (k) m = MONTHS[k];
      const dm = s.match(/\b([0-3]?\d)\b(?!\s*(19|20)\d\d)/); if (m && dm && +dm[1] <= 31) d = +dm[1];
    }
    if (!m) return new Date(Date.UTC(+y, 11, 31));
    if (!d) return new Date(Date.UTC(+y, m, 0)); // dernier jour du mois
    return new Date(Date.UTC(+y, m - 1, d));
  }

  function bestAccepted(sherpa) {
    if (!sherpa || !sherpa.found) return null;
    const ok = sherpa.paths.filter((p) => p.versions.includes("accepted") && !p.fee && p.locations.some((l) => HAL_PLACES.includes(l)));
    return ok.length ? ok.reduce((a, b) => (b.embargoMonths < a.embargoMonths ? b : a)) : null;
  }
  function bestPublished(sherpa) {
    if (!sherpa || !sherpa.found) return null;
    const ok = sherpa.paths.filter((p) => p.versions.includes("published") && !p.fee && p.locations.some((l) => HAL_PLACES.includes(l)));
    return ok.length ? ok.reduce((a, b) => (b.embargoMonths < a.embargoMonths ? b : a)) : null;
  }

  // Calcule le verdict à partir du type, de la date, des réponses du chercheur et de Sherpa
  function analyse(it, a, sherpa, now) {
    now = now || new Date();
    if (it.itemType !== "journalArticle")
      return { kind: "other", text: "Ce n’est pas un article de revue : le droit de déposer le manuscrit accepté prévu par la loi ne s’applique pas. Tout dépend du contrat d’édition et de la politique de l’éditeur ; en cas de doute, demandez au référent HAL." };
    if (a.manuscript === "no")
      return { kind: "no", text: "Il faut disposer du manuscrit accepté (version après relecture, avant mise en page). Sans lui, regardez si l’éditeur autorise le dépôt de son PDF (ci-dessous)." };

    const pub = pubDate(it.date);
    const lawYes = a.funding === "yes" && a.coauth === "yes";
    const lawNo = a.funding === "no" || a.coauth === "no";
    const lawDate = pub && lawYes ? plus(pub, SHS_MONTHS) : null;
    const acc = bestAccepted(sherpa);
    const pubrDate = pub && acc ? plus(pub, acc.embargoMonths) : null;
    const routes = [];
    if (lawDate) routes.push({ date: lawDate, src: "la loi (12 mois maximum en sciences humaines et sociales)" });
    if (pubrDate) routes.push({ date: pubrDate, src: "la politique de l’éditeur" + (acc.embargoMonths ? ` (embargo de ${acc.embargoMonths} mois)` : "") });
    if (routes.length) {
      const r = routes.reduce((x, y) => (y.date < x.date ? y : x));
      return now >= r.date
        ? { kind: "ok", text: `Dépôt du manuscrit accepté possible avec diffusion immédiate, d’après ${r.src}.` }
        : { kind: "wait", text: `Dépôt du manuscrit accepté possible dès maintenant, avec diffusion différée jusqu’au ${fmt(r.date)} au plus tard (à indiquer dans HAL), d’après ${r.src}.` };
    }
    if (!pub) return { kind: "ask", text: "La date de publication manque dans Zotero : impossible de calculer l’échéance." };
    // sans la politique de l'éditeur (pas de clé, panne, revue absente), ne pas dire qu'elle interdit le dépôt
    if (lawNo) return { kind: "no", text: "Les conditions de la loi ne sont pas réunies (financement public ou accord des coauteurs) " + (sherpa && sherpa.found ? "et la politique de l’éditeur n’ouvre pas ce dépôt" : "et la politique de l’éditeur n’est pas connue ici") + ". Voyez avec le référent HAL." };
    if (!lawYes) return { kind: "ask", text: "Répondez aux deux questions ci-dessus pour savoir si la loi s’applique à ce dépôt." };
    return { kind: "no", text: "Aucune voie de dépôt n’apparaît. Voyez avec le référent HAL." };
  }

  const KIND = { ok: "#1a6b3c", wait: "#a8660c", no: "#8b1a2a", ask: "#555", other: "#555" };
  const css = "details.aide{margin-top:6px;font-size:.88rem}details.aide>summary{cursor:pointer;color:var(--accent,#8b1a2a)}" +
    ".aidebox{border-left:3px solid var(--rule,#ccc);padding:6px 12px;margin:6px 0}.aidebox label{display:block;margin:6px 0}.aidebox select{margin-left:6px;padding:3px}" +
    ".aidebox .verdict{font-weight:600;margin:8px 0}.aidebox ul{margin:4px 0 4px 16px}.aidebox .small{color:var(--muted,#666);font-size:.82rem}";

  const state = new Map(); // key -> { open, funding, coauth, manuscript, sherpa }
  const cache = new Map();
  async function loadSherpa(it) {
    const id = (it.issn || "") + "|" + (it.publicationTitle || "");
    if (cache.has(id)) return cache.get(id);
    let res;
    try {
      const r = await fetch("/.netlify/functions/sherpa-check?issn=" + encodeURIComponent(it.issn || "") + "&title=" + encodeURIComponent(it.publicationTitle || ""));
      res = r.status === 503 ? { error: "no_key" } : r.ok ? await r.json() : { error: "unavailable" };
    } catch (e) { res = { error: "unavailable" }; }
    if (!res.error || res.error === "no_key") cache.set(id, res);      // panne passagère : nouvelle demande à la prochaine ouverture
    return res;
  }

  const sel = (id, v) => `<select data-q="${id}">${[["?", "Je ne sais pas"], ["yes", "Oui"], ["no", "Non"]].map(([k, l]) => `<option value="${k}"${k === v ? " selected" : ""}>${l}</option>`).join("")}</select>`;
  function pathLine(p, label) {
    if (!p) return `<li>${label} : aucune autorisation de dépôt en archive ouverte (sans frais) trouvée.</li>`;
    return `<li>${label} : autorisé en archive ouverte, ${p.embargoMonths ? "embargo de " + p.embargoMonths + " mois" : "sans embargo"}${p.licenses.length ? ", licence " + esc(p.licenses.join("/")) : ""}${p.conditions.length ? ". Conditions : " + esc(p.conditions.join(" ; ")) : ""}.</li>`;
  }

  function view(it, st) {
    const q = it.itemType === "journalArticle" ? `
      <label>Recherche financée au moins pour moitié par des fonds publics ? ${sel("funding", st.funding)}</label>
      <label>Accord de tous les coauteurs ? ${sel("coauth", st.coauth)}</label>
      <label>Vous avez le manuscrit accepté (après relecture, avant mise en page) ? ${sel("manuscript", st.manuscript)}</label>` : "";
    const v = analyse(it, st, st.sherpa && !st.sherpa.error ? st.sherpa : null);      // null : politique non consultée
    let pol = "";
    if (it.itemType === "journalArticle") {
      const s = st.sherpa;
      if (!s) pol = '<p class="small">Consultation de la politique de l’éditeur…</p>';
      else if (s.error === "no_key") pol = '<p class="small">La politique de l’éditeur n’est pas encore affichée ici : <a href="https://openpolicyfinder.jisc.ac.uk/" target="_blank" rel="noopener">consulter Open Policy Finder</a>.</p>';
      else if (s.error) pol = `<p class="small">Politique de l’éditeur indisponible ${s.error === "bad_key" ? "(clé refusée par Open Policy Finder)" : ""} : <a href="https://openpolicyfinder.jisc.ac.uk/" target="_blank" rel="noopener">consulter Open Policy Finder</a>.</p>`;
      else if (!s.found) pol = '<p class="small">Revue introuvable dans Open Policy Finder : <a href="https://openpolicyfinder.jisc.ac.uk/" target="_blank" rel="noopener">chercher à la main</a>.</p>';
      else pol = `<p><b>${esc(s.title)}</b>${s.publisher ? " (" + esc(s.publisher) + ")" : ""}${s.prohibited ? " — une des politiques interdit l’accès ouvert" : ""}</p><ul>${pathLine(bestAccepted(s), "Manuscrit accepté")}${pathLine(bestPublished(s), "PDF éditeur")}</ul><p class="small"><a href="${esc(s.url)}" target="_blank" rel="noopener">Détail sur Open Policy Finder</a></p>`;
    }
    return `<div class="aidebox">${q}<div class="verdict" style="color:${KIND[v.kind]}">${esc(v.text)}</div>${pol}
      <p class="small">Information indicative, pas un avis juridique. Textes : <a href="https://www.legifrance.gouv.fr/eli/loi/2016/10/7/2016-1321/jo/article_30" target="_blank" rel="noopener">article 30 de la loi pour une République numérique</a>. En cas de doute, contactez le référent HAL.</p></div>`;
  }

  // Ajoute l'aide sous chaque publication portant un <div class="aide" data-k="clé">
  function mount(root, items, status) {
    if (!document.getElementById("aidecss")) document.head.append(Object.assign(document.createElement("style"), { id: "aidecss", textContent: css }));
    root.querySelectorAll(".aide").forEach((box) => {
      const it = items.find((x) => x.key === box.dataset.k); if (!it) return;
      const st = state.get(it.key) || { open: false, funding: "?", coauth: "?", manuscript: "?" }; state.set(it.key, st);
      const d = document.createElement("details"); d.className = "aide"; d.open = st.open;
      d.innerHTML = '<summary>Puis-je déposer le texte intégral ?</summary><div class="body"></div>';
      const body = d.querySelector(".body");
      const draw = () => { body.innerHTML = view(it, st); };
      d.addEventListener("toggle", async () => {
        st.open = d.open; if (!d.open) return;
        draw();
        if (it.itemType === "journalArticle" && !st.sherpa) { st.sherpa = await loadSherpa(it); draw(); }
      });
      body.addEventListener("change", (e) => { const k = e.target.dataset.q; if (k) { st[k] = e.target.value; draw(); } });
      box.replaceChildren(d);
      if (st.open) { draw(); if (it.itemType === "journalArticle" && !st.sherpa) loadSherpa(it).then((s) => { st.sherpa = s; draw(); }); }
    });
  }

  const api = { mount, analyse, pubDate };
  if (typeof module !== "undefined") module.exports = api; else window.HalAide = api;
})();
