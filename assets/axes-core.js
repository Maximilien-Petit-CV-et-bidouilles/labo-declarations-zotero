/* Repérage des AXES du laboratoire (PICMAP, MOPTIS, OCSO) dans le TITRE d'une notice. Fonctions pures, testables hors navigateur.
   Le dictionnaire traduit en mots les thèmes décrits sur https://www.larequoi.uvsq.fr/axes-de-recherche ; il est volontairement
   large et ne produit que des SUGGESTIONS, proposées aux seules notices sans axe. Une personne confirme, modifie ou écarte (page Admin).
   Même écriture que ddrs-core.js : mots sans accent, minuscules ; « * » en fin de mot = n'importe quelle terminaison. À modifier librement ci-dessous. */
(function (root) {
  'use strict';
  const D = (typeof module !== 'undefined' && module.exports) ? require('./ddrs-core.js') : root.DDRS;
  const ORDER = ['PICMAP', 'MOPTIS', 'OCSO'];

  const TERMS = {
    // Axe 1 : pilotage du changement et management stratégique des acteurs et des processus
    PICMAP: [
      'strategi*', 'management strategique', 'strategic management', 'conduite du changement', 'pilotage du changement', 'management du changement', 'changement organisationnel',
      'change management', 'organizational change', 'organisational change', 'transformation organisationnelle', 'pilotage', 'management international',
      'international management', 'internationalisation', 'internationalization', 'multinational*', 'gestion des ressources humaines', 'ressources humaines', 'grh',
      'human resource*', 'hrm', 'gestion des competences', 'systeme* qualite', 'management de la qualite', 'quality management', 'innovation*', 'processus',
      'business process*', 'performance organisationnelle', 'organizational performance', 'management responsable', 'responsible management', 'management integre',
      'integrated management', 'leadership', 'management des processus'
    ],
    // Axe 2 : management des organisations publiques et du tiers secteur
    MOPTIS: [
      'organisation* publique*', 'public organization*', 'public organisation*', 'management public', 'public management', 'new public management', 'nouveau management public',
      'administration* publique*', 'public administration', 'secteur public', 'public sector', 'service* public*', 'public service*', 'politique* publique*', 'public policy', 'public policies',
      'collectivite* territoriale*', 'collectivite* locale*', 'territorial', 'local government*', 'municipal*', 'commune*', 'hopital', 'hopitaux', 'hospital*', 'sante', 'health*',
      'etablissement* public*', 'enseignement superieur', 'higher education', 'universite*', 'tiers secteur', 'third sector', 'economie sociale', 'economie sociale et solidaire',
      'social and solidarity economy', 'association*', 'non profit', 'nonprofit', 'not for profit', 'mutuelle*', 'cooperative*', 'co operative*', 'fondation*',
      'organisation* hybride*', 'hybrid organization*', 'hybrid organisation*', 'logique administrative', 'ess'
    ],
    // Axe 3 : organisations, communication et société
    OCSO: [
      'communication*', 'systeme* d information', 'information system*', 'construction de sens', 'sensemaking', 'sense making', 'intrapreneuriat', 'intrapreneurship',
      'entrepreneuriat', 'entrepreneuria*', 'entrepreneurship', 'entrepreneur*', 'teletravail', 'remote work*', 'telework*', 'travail hybride', 'hybrid work', 'salariat',
      'formes de travail', 'future of work', 'avenir du travail', 'intelligence artificielle', 'artificial intelligence', 'ia generative', 'generative ai', 'chatgpt', 'big data',
      'data', 'donnees', 'plateforme*', 'platform*', 'economie de plateformes', 'gig economy', 'uberisation', 'democratie participative', 'participatory democracy',
      'societal*', 'societe', 'society', 'numerique*', 'digital*', 'culture organisationnelle', 'organizational culture', 'modes d organisation', 'responsabilite sociale', 'social responsibility'
    ],
  };

  function build(terms) {
    const m = {};
    ORDER.forEach((a) => { m[a] = D.build((terms || TERMS)[a], []); });
    return {
      // { PICMAP: [mots repérés], … } (seuls les axes repérés sont présents)
      match(title) {
        const out = {};
        ORDER.forEach((a) => { const w = m[a].match(title); if (w.length) out[a] = w; });
        return out;
      },
    };
  }

  // axes déjà choisis dans la notice (champ axes du bloc [DLAB] : « PICMAP,OCSO » ou « none »)
  function parse(v) {
    const set = new Set(String(v || '').split(/[,;|\s]+/).map((x) => x.trim().toUpperCase()).filter(Boolean));
    return ORDER.filter((a) => set.has(a));
  }

  // État d'une notice : axes confirmés (choix humain, champ axes) ; axes suggérés seulement si AUCUN axe n'est coché
  // et que les suggestions n'ont pas été écartées (axes_auto: no).
  function state(flags, matches) {
    const f = flags || {};
    const axes = parse(f.axes);
    const dismissed = String(f.axes_auto || '').toLowerCase() === 'no';
    const suggested = !axes.length && !dismissed ? ORDER.filter((a) => matches && matches[a]) : [];
    return { axes, suggested, dismissed, words: matches || {} };
  }

  const api = { build, parse, state, ORDER, TERMS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.AXES = api;
})(typeof self !== 'undefined' ? self : this);
