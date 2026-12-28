/* Repérage des AXES du laboratoire (PICMAP, MOPTIS, OCSO) dans une notice. Fonctions pures, testables hors navigateur.
   Le dictionnaire traduit en mots les thèmes décrits sur https://www.larequoi.uvsq.fr/axes-de-recherche. Il ne produit que des
   SUGGESTIONS, proposées aux seules notices sans axe. Une personne confirme, modifie ou écarte (page Admin).

   Règle : chaque axe reçoit des points. Un mot SÛR vaut 3, un mot AMBIGU (« stratégie », « données »…) vaut 1.
   Ces points sont multipliés selon l'endroit : titre et mots-clés × 3, titre de l'ouvrage, revue ou colloque × 1, résumé × 1.
   L'axe en tête est proposé s'il atteint MIN points ; un autre ne l'est que s'il atteint SHARE du score du premier.
   Même écriture que ddrs-core.js : mots sans accent, minuscules ; « * » en fin de mot = n'importe quelle terminaison. */
(function (root) {
  'use strict';
  const D = (typeof module !== 'undefined' && module.exports) ? require('./ddrs-core.js') : root.DDRS;
  const ORDER = ['PICMAP', 'MOPTIS', 'OCSO'];

  const MIN = 6, SHARE = 0.5;

  const TERMS = {
    // Axe 1 : pilotage du changement et management stratégique des acteurs et des processus
    PICMAP: [
      'management strategique', 'strategic management', 'conduite du changement', 'pilotage du changement', 'management du changement', 'changement* organisationnel*',
      'change management', 'readiness for change', 'organizational change*', 'organisational change*', 'transformation* organisationnelle*', 'organizational transformation*', 'management international',
      'international management', 'international business', 'internationalisation', 'internationalization', 'multinational*', 'globalization', 'competence* interculturelle*', 'intercultural competence*',
      'gestion des ressources humaines', 'ressources humaines', 'grh', 'human resource*', 'hrm', 'rh', 'gestion des competences', 'gestion des talents', 'talent*', 'engagement des salaries', 'employee commitment',
      'engagement au travail', 'cynisme organisationnel', 'systeme* qualite', 'management de la qualite', 'quality management', 'quality performance', 'quality 4 0', 'tqm', 'innovation*', 'innovacion*',
      'r and d', 'business process*', 'management des processus', 'performance organisationnelle', 'organizational performance', 'management responsable', 'responsible management',
      'management integre', 'integrated management', 'leadership', 'resilience organisationnelle', 'organizational resilience', 'resilience en management', 'resilience in management', 'resiliencia en la gestion',
      'apprentissage organisationnel', 'organizational learning', 'connaissances tacites', 'tacit knowledge', 'knowledge management', 'gestion des connaissances', 'capacite* creative*', 'creative capabilit*',
      'capacidades creativas', 'capacite* dynamique*', 'dynamic capabilit*', 'controle de gestion', 'management control', 'essaimage', 'spin off*', 'downsizing', 'supply chain'
    ],
    // Axe 2 : management des organisations publiques et du tiers secteur
    MOPTIS: [
      'organisation* publique*', 'public organization*', 'public organisation*', 'management public', 'public management', 'nouveau management public',
      'action publique', 'public action', 'valeur* publique*', 'public value*', 'innovation* publique*', 'public innovation*', 'interet general', 'public interest', 'bureaucrati*', 'fonction publique', 'agent* public*',
      'administration* publique*', 'public administration*', 'secteur public', 'public sector', 'service* public*', 'public service*', 'politique* publique*', 'public policy', 'public policies', 'politique* culturelle*', 'cultural polic*',
      'collectivite* territoriale*', 'collectivite* locale*', 'intelligence territoriale', 'territorial intelligence', 'inclusive territor*', 'territoire* inclusif*', 'local government*', 'municipal*', 'intercommunal*', 'maire*', 'elu* loca*', 'democratie locale',
      'hopital', 'hopitaux', 'hospitalier*', 'hospitaliere*', 'hospital', 'hospitals', 'sante', 'health', 'healthcare', 'health care', 'soins', 'soignant*', 'medica*', 'desert* medica*', 'telemedecine', 'telemedicine', 'patient*', 'ehpad', 'personnes agees', 'vieillissement*', 'bien vieillir',
      'etablissement* public*', 'etablissement* scolaire*', 'enseignement superieur', 'higher education', 'universite*', 'university', 'universities', 'rsu', 'enseignants chercheurs',
      'tiers secteur', 'third sector', 'economie sociale', 'social and solidarity economy', 'entreprise* sociale*', 'social enterprise*', 'monde associatif', 'associations', 'milieu associatif',
      'but non lucratif', 'non profit', 'nonprofit', 'not for profit', 'mutuelle*', 'mutual insurance', 'cooperative*', 'co operative*', 'fondations', 'organisation* hybride*', 'hybrid organization*', 'hybrid organisation*', 'logique administrative', 'ess'
    ],
    // Axe 3 : organisations, communication et société
    OCSO: [
      'communication*', 'systeme* d information', 'information system*', 'construction de sens', 'sensemaking', 'sense making', 'intrapreneuriat', 'intrapreneurship',
      'entrepreneuria*', 'entrepreneurship', 'entrepreneur*', 'startup*', 'start up*', 'teletravail', 'remote work*', 'telework*', 'travail hybride', 'hybrid work', 'salariat',
      'formes de travail', 'future of work', 'avenir du travail', 'intelligence artificielle', 'artificial intelligence', 'ia', 'ai', 'generative ai', 'chatgpt', 'big data', 'data science',
      'reseaux sociaux', 'social media', 'social network*', 'microblogging', 'reseaux numeriques', 'telephonie', 'internet', 'economie de plateformes', 'plateforme* digitale*', 'plateforme* numerique*', 'gig economy', 'uberisation', 'gamification',
      'democratie participative', 'participatory democracy', 'transformation* societale*', 'numerique', 'numeriques', 'digital*', 'digitalisation', 'smart cit*', 'soft power', 'hard power', 'diplomati*', 'lobbying', 'opinion publique',
      'culture organisationnelle', 'organizational culture', 'responsabilite sociale', 'responsabilite societale', 'social responsibility', 'comportement* du consommateur', 'consumer behavio*', 'ecoresponsable*', 'citoyennete'
    ],
  };
  // Mots ambigus : un point seulement
  const WEAK = {
    PICMAP: ['strategi*', 'pilotage', 'processus', 'process', 'performance', 'changement*', 'transformation*', 'resilience', 'qualite', 'quality', 'salaries', 'employee*', 'managers', 'managerial*', 'manageria*', 'international*', 'intercultur*', 'collaborati*', 'pme', 'sme', 'smes', 'competence*'],
    MOPTIS: ['public*', 'territoire*', 'territorial*', 'communes', 'association*', 'fondation*', 'solidaire*', 'solidarity', 'enseignement', 'education', 'vieillesse', 'state', 'etat', 'ecole*'],
    OCSO: ['data', 'donnees', 'plateforme*', 'platform*', 'societe', 'society', 'societal*', 'technologi*', 'citoyen*', 'citizen*', 'culture', 'media*', 'politics', 'politique', 'democrati*', 'consommateur*', 'consumer*', 'modes d organisation', 'social', 'connecte*', 'emplo*'],
  };
  // Expressions trompeuses, retirées avant la recherche
  const EXCLUSIONS = {
    PICMAP: ['appel a communication*', 'processus de publication', 'rh negatif'],
    MOPTIS: ['hospitality', 'mise en commun', 'soins de beaute', 'patiente*', 'data public*', 'grand public', 'opinion publique', 'publications', 'publication'],
    OCSO: ['ai je', 'societe* cotee*', 'innovation* sociale*', 'social innovation*', 'data collection', 'data analysis', 'data were', 'data was', 'collecte de donnees', 'base* de donnees', 'economie sociale', 'social enterprise*', 'social and solidarity economy', 'politique* publique*', 'politique* culturelle*', 'emplo* de'],
  };

  function build(terms, weak, exclusions) {
    const m = {}, w = {};
    ORDER.forEach((a) => { const x = (exclusions || EXCLUSIONS)[a] || []; m[a] = D.build((terms || TERMS)[a], x); w[a] = D.build((weak || WEAK)[a], x); });
    const uniq = (l) => Array.from(new Set(l));
    // points et mots d'un axe pour une notice
    function score(a, it) {
      let n = 0; const words = [];
      const add = (list, pts, where) => uniq(list).forEach((x) => { n += pts; const s = x + (where ? ' (' + where + ')' : ''); if (!words.includes(s)) words.push(s); });
      const both = (text, k, where) => { const sure = m[a].match(text); add(sure, 3 * k, where); add(w[a].match(text).filter((x) => !sure.some((y) => (' ' + y + ' ').includes(' ' + x + ' '))), k, where); };
      both(it.title || '', 3, '');
      (it.tags || []).forEach((t) => both(t, 3, 'mots-clés'));
      if (it.itemType === 'bookSection') both(it.bookTitle || '', 1, 'ouvrage');
      else both(it.publicationTitle || it.conferenceName || '', 1, 'revue');
      const sure = D.inAbstract(m[a], it, 'axes');
      add(sure, 3, 'résumé');
      return { n, words };
    }
    function rank(it) { return ORDER.map((a) => ({ a, ...score(a, it || {}) })).sort((x, y) => y.n - x.n); }
    return {
      rank,
      // mots sûrs d'un texte, tous axes confondus (utilisé par le serveur pour résumer le résumé)
      all(text) { return uniq(ORDER.reduce((l, a) => l.concat(m[a].all(text)), [])); },
      // { PICMAP: [mots repérés], … } : seulement les axes proposés
      forItem(it) {
        const r = rank(it), out = {}, top = r[0].n;
        if (top < MIN) return out;
        ORDER.forEach((a) => { const x = r.find((y) => y.a === a); if (x.n >= MIN && x.n >= top * SHARE) out[a] = x.words; });
        return out;
      },
      match(title) { return this.forItem({ title }); },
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

  const api = { build, parse, state, ORDER, TERMS, WEAK, EXCLUSIONS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.AXES = api;
})(typeof self !== 'undefined' ? self : this);
