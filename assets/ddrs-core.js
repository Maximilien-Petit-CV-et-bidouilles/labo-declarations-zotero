/* Repérage du thème « DDRS » (développement durable et responsabilité sociétale) dans le TITRE d'une notice.
   Fonctions pures, testables hors navigateur. Le résultat est une SUGGESTION : un mot-clé peut se tromper
   (faux positif ou publication sur le sujet sans le mot). Chaque mot repéré est affiché pour que la personne puisse juger.

   Pour modifier le dictionnaire : éditer les listes TERMS_FR / TERMS_EN ci-dessous.
   - Écrire les mots sans accent, en minuscules ; le tiret et l'apostrophe valent une espace.
   - « * » en fin de mot = n'importe quelle terminaison (ex. « environnement* » : environnemental, environnementaux…).
   - EXCLUSIONS : expressions retirées du titre avant la recherche (ex. « avantage concurrentiel durable »). */
(function (root) {
  'use strict';

  const TERMS_FR = [
    'developpement durable', 'developpement soutenable', 'durabilite', 'soutenabilite', 'durable*',
    'responsabilite societale', 'responsabilite sociale', 'responsabilite environnementale', 'rse', 'rso', 'ddrs', 'dd rs', 'dd rso',
    'transition ecologique', 'transition energetique', 'transition socio ecologique', 'transition juste', 'ecologi*', 'environnement*',
    'climat', 'climatique*', 'carbone', 'decarbonation', 'neutralite carbone', 'biodiversite', 'economie circulaire', 'decroissance',
    'economie sociale et solidaire', 'greenwashing', 'ecoblanchiment', 'eco conception', 'ecoconception', 'eco responsable*', 'ecoresponsable*', 'eco fatigue', 'ecofatigue', 'rsu', 'lobbying responsable', 'gaspillage alimentaire',
    'entreprise* sociale*', 'but non lucratif', 'ethique*', 'lanceur* d alerte',
    'energie* renouvelable*', 'empreinte ecologique', 'empreinte carbone', 'commerce equitable', 'consommation responsable', 'achats responsables',
    'investissement responsable', 'investissement socialement responsable', 'finance durable', 'finance verte', 'finance solidaire',
    'reporting extra financier', 'performance extra financiere', 'esg', 'objectifs de developpement durable',
    // « diversite » seul est trop large (diversité d'approches…) : on exige un contexte d'inclusion ou de management
    'gestion de la diversite', 'management de la diversite', 'diversite et inclusion', 'diversite de genre',
    'inclusion', 'inclusif*', 'egalite professionnelle', 'egalite femmes hommes', 'handicap',
    'ethique des affaires', 'entreprise a mission', 'societe a mission', 'raison d etre', 'impact social', 'impact societal'
  ];
  const TERMS_EN = [
    'sustainable development', 'sustainability', 'sustainable', 'corporate social responsibility', 'social responsibility', 'csr', 'corporate sustainability',
    'environmental*', 'ecological*', 'climate', 'climate change', 'carbon', 'decarbonization', 'decarbonisation', 'net zero', 'biodiversity',
    'circular economy', 'degrowth', 'social and solidarity economy', 'greenwashing', 'green washing',
    'green marketing', 'green finance', 'green bond*', 'green economy', 'green innovation', 'green supply chain', 'green hrm', 'green transition',
    'eco friendly', 'eco design', 'renewable energy', 'just transition', 'fair trade', 'triple bottom line', 'responsible investment', 'responsible management',
    'responsible consumption', 'responsible innovation', 'socially responsible', 'esg', 'sdg', 'sdgs', 'sustainable development goals',
    'diversity management', 'diversity and inclusion', 'gender diversity', 'inclusion', 'inclusive',
    'corporate responsibility', 'responsible lobbying', 'food waste', 'non profit', 'nonprofit', 'not for profit', 'ethic*', 'whistleblow*', 'gender equality', 'disability', 'social impact', 'societal impact', 'purpose driven', 'benefit corporation', 'social enterprise'
  ];
  const EXCLUSIONS = [
    'avantage* concurrentiel* durable*', 'durabilite de l avantage concurrentiel', 'durabilite des avantages concurrentiels',
    'sustainable competitive advantage*', 'sustained competitive advantage*', 'competitive advantage sustainability',
    'bien* durable*', 'durable good*', 'durable consumer good*'
  ];

  const norm = (v) => String(v || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[’'`´\-–—_/]/g, ' ').replace(/&/g, ' and ')
    .replace(/[^a-z0-9* ]/g, ' ').replace(/\s+/g, ' ').trim();

  const esc = (s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  // « mot* » → terminaison libre ; chaque terme doit tomber sur des limites de mots
  const toRe = (t) => new RegExp('(^| )(' + norm(t).split(' ').map((w) => esc(w).replace(/\*/g, '[a-z0-9]*')).join(' ') + ')(?= |$)', 'g');

  function build(terms, exclusions) {
    const T = (terms || TERMS_FR.concat(TERMS_EN)).map((t) => ({ t: norm(t).replace(/\*/g, ''), re: toRe(t) }));
    const X = (exclusions || EXCLUSIONS).map(toRe);
    return {
      // renvoie la liste (sans doublon) des mots repérés dans le titre ; [] si aucun
      match(title) {
        let s = ' ' + norm(title).replace(/\*/g, ' ') + ' ';
        s = s.trim();
        X.forEach((re) => { re.lastIndex = 0; s = s.replace(re, ' ').replace(/\s+/g, ' ').trim(); });
        const found = [];
        T.forEach((x) => {
          x.re.lastIndex = 0;
          let m;
          while ((m = x.re.exec(s))) { const w = m[2]; if (!found.includes(w)) found.push(w); if (m.index === x.re.lastIndex) x.re.lastIndex++; }
        });
        // « sustainable development » et « sustainable » : ne garder que le plus long si l'un contient l'autre
        return found.filter((w) => !found.some((o) => o !== w && o.length > w.length && (' ' + o + ' ').includes(' ' + w + ' ')));
      },
    };
  }

  // État final d'une notice : le choix manuel (champ ddrs du bloc [DLAB] : yes / no) l'emporte sur le dictionnaire.
  //   manual : true si un administrateur a tranché ; on : l'étiquette s'affiche ; kind :
  //   'confirmed' (validé, et le dictionnaire avait repéré un mot) · 'added' (ajouté à la main) · 'excluded' (écarté alors que le dictionnaire avait repéré un mot)
  //   · 'none-manual' (écarté, rien repéré) · 'suggested' (repéré par le dictionnaire, pas encore tranché) · 'none' (rien)
  function state(flag, matches) {
    const hit = !!(matches && matches.length);
    const f = String(flag || '').toLowerCase();
    if (f === 'yes') return { on: true, manual: true, kind: hit ? 'confirmed' : 'added' };
    if (f === 'no') return { on: false, manual: true, kind: hit ? 'excluded' : 'none-manual' };
    return { on: hit, manual: false, kind: hit ? 'suggested' : 'none' };
  }

  // Mots repérés pour une notice : le titre ; pour un chapitre sans résultat, le titre de l'ouvrage (le mot est alors suivi de « (ouvrage) »).
  function forItem(builder, it) {
    const w = builder.match((it && it.title) || '');
    if (w.length || !it || it.itemType !== 'bookSection') return w;
    return builder.match(it.bookTitle || '').map((x) => x + ' (ouvrage)');
  }

  const api = { build, norm, state, forItem, TERMS_FR, TERMS_EN, EXCLUSIONS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.DDRS = api;
})(typeof self !== 'undefined' ? self : this);
