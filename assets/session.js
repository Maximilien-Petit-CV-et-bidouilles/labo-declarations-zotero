/* Envoi direct ou salle d'attente ? Pages Import, Publication et Conférence.
   Un administrateur déjà connecté dans l'Admin est reconnu ici : ses notices vont directement dans Zotero. Pour tous les autres, rien n'est chargé de l'extérieur.
   C'est le serveur qui décide (netlify/functions/lib/attente.js) ; cette page ne fait qu'annoncer ce qui va se passer.
   LabSession.send(adresse, contenu, { box, wait }) → envoi d'un formulaire : { r, body } ou { stopped:true } ; lève une erreur si le réseau est coupé.
   LabSession.linkedName(liste déroulante, noms) : lien personnel (« ?nom=Marie Durand ») → nom du déclarant déjà choisi.
   LabSession.ready → Promise ; .waits() ; .signed() ; .headers() → Promise<en-têtes> ; .problem(options) → Promise<'login' | 'anonymous' | 'stop'> ; .onchange */
(function () {
  'use strict';
  const KEY = 'gotrue.user', WIDGET = 'https://identity.netlify.com/v1/netlify-identity-widget.js';
  const S = { user: null, lost: false, on: false, onchange: null };
  const remembered = () => { try { return !!localStorage.getItem(KEY); } catch (_) { return false; } };
  const bar = () => document.getElementById('session-bar');
  let loading = null, wake = null;

  function widget() {
    if (!loading) loading = new Promise((ok, ko) => {
      const s = document.createElement('script'); s.src = WIDGET; s.onerror = () => { loading = null; s.remove(); ko(new Error('module de connexion bloqué')); };
      const pret = () => {
        const w = window.netlifyIdentity; if (!w) { loading = null; ko(new Error('module de connexion absent')); return; }
        let done = false; const end = () => { if (!done) { done = true; ok(w); } };
        w.on('init', end);
        w.on('login', (u) => { w.close(); S.user = u; S.lost = false; changed(); if (wake) wake('login'); });
        w.on('logout', () => { S.user = null; changed(); });
        if (!document.getElementById('netlify-identity-widget')) w.init();
        if (w.currentUser()) end(); setTimeout(end, 5000);
      };
      // puis l’habillage de la fenêtre (français, clavier) ; la connexion reste possible sans lui
      s.onload = () => { const c = document.createElement('script'); c.src = '/assets/connexion.js'; c.onload = c.onerror = pret; document.head.append(c); };
      document.head.append(s);
    });
    return loading;
  }
  const mail = (u) => (u && (u.email || (u.user_metadata && u.user_metadata.email))) || 'administrateur';
  function changed() {
    const b = bar(); if (b) {
      b.textContent = ''; b.hidden = !S.user && !S.lost && !S.on; b.className = 'session-bar' + (S.user ? ' is-in' : '');
      const t = document.createElement('span'); b.append(t);
      t.textContent = S.user ? `Connecté : ${mail(S.user)}. Vos notices vont directement dans Zotero.`
        : (S.lost ? 'Votre connexion à l’Admin n’a pas pu être vérifiée. ' : '') + (S.on ? 'Vos notices seront relues par le laboratoire avant d’être ajoutées à Zotero.' : S.lost ? 'Vous pouvez continuer sans connexion.' : '');
      if (S.lost) { const c = document.createElement('button'); c.type = 'button'; c.className = 'btn-secondary'; c.textContent = 'Me reconnecter'; c.addEventListener('click', () => login().catch(() => { t.textContent = 'La fenêtre de connexion ne s’ouvre pas : connectez-vous dans l’Admin, puis rechargez cette page.'; })); b.append(' ', c); }
    }
    if (S.onchange) S.onchange();
  }
  const login = () => widget().then((w) => w.open('login'));

  // La connexion a expiré ou n'est pas acceptée pendant un envoi : la personne choisit. Rien n'est envoyé en son nom sans sa réponse.
  function problem(o) {
    const box = o.box; S.user = null; S.lost = true; changed(); box.textContent = ''; box.hidden = false;
    const p = document.createElement('p'); p.tabIndex = -1; p.textContent = o.message; box.append(p);
    const row = document.createElement('div'); row.className = 'row'; box.append(row);
    return new Promise((ok) => {
      const end = (v) => { wake = null; box.hidden = true; box.textContent = ''; if (v === 'anonymous') { S.lost = false; changed(); } ok(v); };
      wake = end;
      [['Me reconnecter', 'btn-secondary strong', () => login().catch(() => { p.textContent = 'La fenêtre de connexion ne s’ouvre pas. Vous pouvez envoyer sans connexion, ou arrêter et vous connecter dans l’Admin.'; })],
        [S.on ? 'Envoyer en salle d’attente' : 'Envoyer sans connexion', 'btn-secondary', () => end('anonymous')], ['Arrêter l’envoi', 'btn-secondary', () => end('stop')]].forEach(([t, c, f]) => { const b = document.createElement('button'); b.type = 'button'; b.className = c; b.textContent = t; b.addEventListener('click', f); row.append(b); });
      box.scrollIntoView({ block: 'center' }); p.focus({ preventScroll: true });
    });
  }

  // Même saisie renvoyée après une coupure : même repère, donc une seule notice en attente
  const lots = new Map(), lotOf = (token) => { if (!lots.has(token)) lots.set(token, Date.now() + '-' + String(token).slice(0, 8)); return lots.get(token); };
  const refused = (r, body) => (r.status === 401 || r.status === 403) && body.trim()[0] === '{';      // refus de la connexion (JSON) ; les autres refus sont en texte simple
  async function send(url, payload, o) {
    for (;;) {
      let auth = null, why = 'Votre connexion a expiré.', r = null, body = '';
      try { auth = await api.headers(); } catch (e) { console.error(e); }
      if (auth) {
        r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify({ ...payload, lot: lotOf(payload.token), start: 0 }) }); body = await r.text();
        if (!auth.Authorization || !refused(r, body)) return { r, body };
        if (r.status === 403) { try { why = JSON.parse(body).message || why; } catch (_) { /* message par défaut */ } }
      }
      if (o.wait) o.wait();
      if ((await problem({ box: o.box, message: why + ' Votre saisie est conservée.' })) === 'stop') return { stopped: true };
    }
  }

  const state = fetch('/.netlify/functions/attente-etat').then((r) => (r.ok ? r.json() : {})).then((d) => { S.on = !!d.on; }).catch(() => {});
  const known = !remembered() ? Promise.resolve() : widget().then((w) => { S.user = w.currentUser() || null; S.lost = !S.user && remembered(); }).catch((e) => { console.error(e); S.lost = true; });
  // Le lien ne prouve pas qui envoie : le nom reste modifiable, une mention le rappelle, et il n'est pas retenu pour les visites suivantes
  function linkedName(select, names) {
    const key = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[-.\s]+/g, ' ').trim();
    let asked = ''; try { asked = key(new URLSearchParams(location.search).get('nom')); } catch (_) { return; }
    const name = asked && names.find((n) => key(n) === asked); if (!name) return;
    select.value = name; const h = document.createElement('span'); h.className = 'linked-name'; h.id = 'linked-name'; h.textContent = 'Nom choisi d’après le lien. Changez-le si ce n’est pas vous.';
    select.insertAdjacentElement('afterend', h); select.setAttribute('aria-describedby', h.id);
    select.addEventListener('change', () => { h.remove(); select.removeAttribute('aria-describedby'); }, { once: true });
  }

  const api = window.LabSession = {
    ready: Promise.all([state, known]).then(changed),
    waits: () => S.on && !S.user, signed: () => !!S.user, problem, send, linkedName,
    async headers() { return S.user ? { Authorization: 'Bearer ' + (await S.user.jwt()) } : {}; },
    set onchange(f) { S.onchange = f; },
  };
})();
