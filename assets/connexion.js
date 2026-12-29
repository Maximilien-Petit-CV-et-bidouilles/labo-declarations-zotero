// Fenêtre de connexion (Netlify Identity) : en français, curseur placé dedans, clavier retenu dedans, Échap la ferme.
(function () {
  'use strict';
  var w = window.netlifyIdentity;
  if (!w) return;
  var ID = 'netlify-identity-widget', avant = null, inertes = [], veille = null;
  var francais = function () { if (w.setLocale) w.setLocale('fr'); };
  var cadre = function () { return [].slice.call(document.querySelectorAll('#' + ID)).filter(function (f) { return getComputedStyle(f).display !== 'none'; })[0]; };
  var noms = { email: 'Adresse e-mail', password: 'Mot de passe' };

  function habiller(doc) {
    var d = doc.querySelector('[role=dialog]');
    if (doc.documentElement.lang !== 'fr') doc.documentElement.lang = 'fr';
    if (!doc.title) doc.title = 'Connexion';
    if (d && !d.getAttribute('aria-label')) { d.setAttribute('aria-label', 'Connexion au back-office'); d.setAttribute('aria-modal', 'true'); }
    [].forEach.call(doc.querySelectorAll('input'), function (i) { if (noms[i.type] && i.getAttribute('aria-label') !== noms[i.type]) i.setAttribute('aria-label', noms[i.type]); });
    var x = doc.querySelector('.btnClose');
    if (x && x.getAttribute('aria-label') !== 'Fermer') x.setAttribute('aria-label', 'Fermer');
    var n = doc.querySelector('a.callOut');
    if (n && !n.style.color) n.style.cssText += ';color:#fff;background:#0e1e25;padding:4px 8px;border-radius:4px';   // lisible sur le voile comme sur le fond blanc du téléphone
  }
  function clavier(e) {
    if (e.key === 'Escape') { e.preventDefault(); w.close(); return; }
    if (e.key !== 'Tab') return;
    var doc = e.currentTarget, f = [].filter.call(doc.querySelectorAll('a[href], button, input, select, textarea'), function (x) { return !x.disabled && x.getClientRects().length; });
    if (!f.length) return;
    var premier = f[0], dernier = f[f.length - 1];
    if (e.shiftKey && (doc.activeElement === premier || doc.activeElement === doc.body)) { e.preventDefault(); dernier.focus(); }
    else if (!e.shiftKey && doc.activeElement === dernier) { e.preventDefault(); premier.focus(); }
  }
  function ouvrir(essai) {
    var f = cadre(), doc = f && f.contentDocument;
    if (!doc || !doc.querySelector('.modalContent button, .modalContent input')) { if (essai < 40) veille = setTimeout(function () { ouvrir(essai + 1); }, 50); return; }
    f.title = 'Connexion au back-office';
    habiller(doc);
    if (!doc.ecoute) {
      doc.ecoute = true;
      doc.addEventListener('keydown', clavier);
      new MutationObserver(function () { habiller(doc); }).observe(doc.body, { childList: true, subtree: true });
    }
    // le reste de la page ne reçoit plus ni clavier ni lecteur d’écran tant que la fenêtre est ouverte
    [].forEach.call(document.body.children, function (el) { if (el.id !== ID && !el.inert && el.tagName !== 'SCRIPT') { el.inert = true; inertes.push(el); } });
    f.focus();
    var champ = doc.querySelector('input') || doc.querySelector('.modalContent button');
    champ.focus();
  }
  function fermer() {
    clearTimeout(veille);
    inertes.forEach(function (el) { el.inert = false; });
    inertes = [];
    if (avant && avant.isConnected && avant.focus) avant.focus();
    avant = null;
  }
  w.on('init', francais);
  w.on('open', function () { francais(); if (!avant) avant = document.activeElement; clearTimeout(veille); veille = setTimeout(function () { ouvrir(0); }, 0); });
  w.on('close', fermer);
  francais();
})();
