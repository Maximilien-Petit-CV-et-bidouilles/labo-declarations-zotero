/* Repérage du thème « DDRS » (développement durable et responsabilité sociétale) dans une notice.
   Fonctions pures, testables hors navigateur. Le résultat est une SUGGESTION : un mot-clé peut se tromper
   (faux positif ou publication sur le sujet sans le mot). Chaque mot repéré est affiché pour que la personne puisse juger.

   Règles (forItem) :
   - un mot SÛR (TERMS_FR / TERMS_EN) dans le titre ou les mots-clés suffit ;
   - un mot AMBIGU (WEAK : « environnement », « inclusion », « climat »…) ne compte que s'il est confirmé par un autre indice
     (autre mot du titre, mot-clé, résumé, nom de la revue ou de l'ouvrage) ;
   - le résumé seul ne suffit que s'il contient au moins deux mots sûrs (ou deux fois le même), dont un précis (hors COMMON) :
     une simple mention du contexte ne compte pas ;
   - chapitre sans résultat : un mot sûr du titre de l'ouvrage suffit.
   Le résumé n'est jamais envoyé au navigateur : le serveur (public-suivi) n'en transmet que les mots repérés (champ « mots » : { ddrs, axes }).

   Pour modifier le dictionnaire : éditer les listes ci-dessous.
   - Écrire les mots sans accent, en minuscules ; le tiret et l'apostrophe valent une espace.
   - « * » en fin de mot = n'importe quelle terminaison (ex. « ecologi* » : écologie, écologique…).
   - EXCLUSIONS : expressions retirées du texte avant la recherche (ex. « avantage concurrentiel durable »). */
(function (root) {
  'use strict';

  const TERMS_FR = [
    'developpement durable', 'developpement soutenable', 'durabilite', 'soutenabilite', 'durable*',
    'responsabilite societale', 'responsabilite sociale', 'responsabilite environnementale', 'rse', 'rso', 'ddrs', 'dd rs', 'dd rso',
    'transition ecologique', 'transition energetique', 'transition socio ecologique', 'transition juste', 'transition environnementale', 'ecologi*', 'environnemental*', 'environnementaux', 'protection de l environnement', 'respect* de l environnement',
    'climatique*', 'rechauffement', 'gaz a effet de serre', 'bilan carbone', 'pollution*', 'dechet*', 'recyclage', 'reemploi', 'sobriete', 'low tech', 'zero dechet', 'ressources naturelles', 'ecotourisme', 'tourisme durable', 'mobilite* douce*', 'ecocitoyen*', 'eco citoyen*', 'eco anxiete', 'ecoanxiete', 'circuit* court*', 'agriculture biologique', 'agroecologi*', 'precarite energetique', 'carbone', 'decarbonation', 'neutralite carbone', 'biodiversite', 'economie circulaire', 'decroissance',
    'economie sociale et solidaire', 'greenwashing', 'ecoblanchiment', 'eco conception', 'ecoconception', 'eco responsable*', 'ecoresponsable*', 'eco fatigue', 'ecofatigue', 'rsu', 'lobbying responsable', 'gaspillage alimentaire',
    'entreprise* sociale*', 'but non lucratif', 'ethique*', 'lanceur* d alerte',
    'energie* renouvelable*', 'empreinte ecologique', 'empreinte carbone', 'commerce equitable', 'consommation responsable', 'achats responsables',
    'investissement responsable', 'investissement socialement responsable', 'finance durable', 'finance verte', 'finance solidaire',
    'reporting extra financier', 'performance extra financiere', 'esg', 'objectifs de developpement durable',
    // « diversite » seul est trop large (diversité d'approches…) : on exige un contexte d'inclusion ou de management
    'gestion de la diversite', 'management de la diversite', 'diversite et inclusion', 'diversite de genre',
    'inclusion sociale', 'inclusion professionnelle', 'inclusion numerique', 'inclusif*', 'inclusive*', 'egalite professionnelle', 'egalite femmes hommes', 'egalite des chances', 'parite', 'handicap*', 'discrimination*', 'pauvrete', 'bien etre au travail', 'qualite de vie au travail',
    'devoir de vigilance', 'csrd', 'double materialite', 'reporting de durabilite', 'loi pacte', 'droits humains', 'droits de l homme', 'les odd', 'des odd', 'aux odd', 'odd n', 'developpement humain', 'innovation* responsable*', 'management responsable', 
    'ethique des affaires', 'entreprise a mission', 'societe a mission', 'raison d etre', 'impact social', 'impact societal'
  ];
  const TERMS_EN = [
    'sustainable development', 'sustainability', 'sustainable', 'corporate social responsibility', 'social responsibility', 'csr', 'corporate sustainability',
    'environmental*', 'ecological*', 'climate change', 'climate policy', 'climate risk*', 'climate action', 'global warming', 'carbon', 'greenhouse gas*', 'emissions', 'pollution', 'recycling', 'waste management', 'ecotourism', 'sustainable tourism', 'natural resource*', 'low carbon', 'energy transition', 'ecological transition', 'sufficiency', 'csrd', 'double materiality', 'human rights', 'poverty', 'decarbonization', 'decarbonisation', 'net zero', 'biodiversity',
    'circular economy', 'degrowth', 'social and solidarity economy', 'greenwashing', 'green washing',
    'green marketing', 'green finance', 'green bond*', 'green economy', 'green innovation', 'green supply chain', 'green hrm', 'green transition',
    'eco friendly', 'eco design', 'renewable energy', 'just transition', 'fair trade', 'triple bottom line', 'responsible investment', 'responsible management',
    'responsible consumption', 'responsible innovation', 'socially responsible', 'esg', 'sdg', 'sdgs', 'sustainable development goals',
    'diversity management', 'diversity and inclusion', 'gender diversity', 'social inclusion', 'inclusive*', 'discrimination', 'well being at work',
    'corporate responsibility', 'responsible lobbying', 'food waste', 'non profit', 'nonprofit', 'not for profit', 'ethic*', 'whistleblow*', 'gender equality', 'disability', 'social impact', 'societal impact', 'purpose driven', 'benefit corporation', 'social enterprise'
  ];
  // Mots AMBIGUS : ne comptent que confirmés par un autre indice (voir forItem)
  const WEAK = [
    'climate crisis', 'crise climatique', 'environnement*', 'environment*', 'climat', 'climate', 'inclusion', 'diversite', 'diversity', 'vigilance', 'nature', 'biologique*', 'responsable*', 'responsible',
    'equite', 'equity', 'solidaire*', 'solidarite', 'solidarity', 'citoyen*', 'energie*', 'energy', 'green', 'vert', 'verte*', 'innovation* sociale*', 'social innovation*'
  ];
  // Mots sûrs dans un titre, mais trop courants dans un résumé pour y suffire (il en faut un autre, plus précis)
  const COMMON = ['environnementa*', 'environmental*', 'ethique*', 'ethic*', 'inclusif*', 'inclusive*', 'durable*', 'sustainable', 'climatique*', 'handicap*'];
  const EXCLUSIONS = [
    'climat* social*', 'climat* organisationnel*', 'climat* de travail', 'climat* scolaire*', 'climat* des affaires', 'climat* ethique*', 'climat* de confiance', 'organizational climate', 'work climate', 'safety climate',
    'environnement* concurrentiel*', 'environnement* numerique*', 'environnement* de travail', 'environnement* incertain*', 'environnement* turbulent*', 'environnement* virtuel*', 'environnement* informatique*', 'environnement* economique*', 'environnement* institutionnel*',
    'competitive environment*', 'business environment*', 'digital environment*', 'work environment*', 'institutional environment*', 'learning environment*', 'environmental uncertainty', 'environmental scanning', 'environmental turbulence',
    'inclusion de variable*', 'inclusion of', 'criteres d inclusion', 'inclusion criteria', 'due diligence',
    'croissance* durable*', 'relation* durable*', 'performance durable', 'sustained growth',
    'avantage* concurrentiel* durable*', 'durabilite de l avantage concurrentiel', 'durabilite des avantages concurrentiels',
    'sustainable economic growth', 'sustainable competitive advantage*', 'sustained competitive advantage*', 'competitive advantage sustainability',
    'bien* durable*', 'durable good*', 'durable consumer good*'
  ];

  const norm = (v) => String(v || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[’'`´\-–—_/]/g, ' ').replace(/&/g, ' and ')
    .replace(/[^a-z0-9* ]/g, ' ').replace(/\s+/g, ' ').trim();

  const esc = (s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  // Un seul motif par liste (au lieu d'un par mot) : assez rapide pour lire les résumés de toute la bibliothèque.
  // Après chaque mot trouvé, la recherche repart au mot suivant : « sustainable development » et « development policy » sont tous deux vus.
  function build(terms, exclusions) {
    const word = (t) => norm(t).split(' ').map((w) => esc(w).replace(/\*/g, '[a-z0-9]*')).join(' ');
    const list = Array.from(new Set((terms || TERMS_FR.concat(TERMS_EN)).map(norm))).sort((a, b) => b.split(' ').length - a.split(' ').length || b.length - a.length);
    const re = new RegExp('(?:^| )(?=((?:' + list.map(word).join('|') + ')(?= |$)))', 'g');
    const X = (exclusions || EXCLUSIONS).length ? new RegExp('(^| )(?:' + (exclusions || EXCLUSIONS).map(word).join('|') + ')(?= |$)', 'g') : null;
    // toutes les occurrences, dans l'ordre du texte ; un mot déjà compris dans une expression plus longue n'est pas répété
    function all(text) {
      let s = norm(text).replace(/\*/g, ' ');
      if (X) s = s.replace(X, ' | ');
      const out = []; let end = -1, m;
      re.lastIndex = 0;
      while ((m = re.exec(s))) {
        const from = m.index + (m[0] ? 1 : 0), to = from + m[1].length;
        if (to > end) { out.push(m[1]); end = to; }
        re.lastIndex = Math.max(m.index + 1, from);
      }
      return out;
    }
    return {
      all,
      // liste (sans doublon) des mots repérés ; [] si aucun
      match(text) {
        const found = Array.from(new Set(all(text)));
        return found.filter((w) => !found.some((o) => o !== w && o.length > w.length && (' ' + o + ' ').includes(' ' + w + ' ')));
      },
    };
  }

  // Mots du résumé transmis au navigateur : deux occurrences au plus par mot
  const twice = (words) => words.filter((w, i) => words.slice(0, i).filter((x) => x === w).length < 2);
  // Occurrences d'un dictionnaire dans le résumé : depuis « mots » (liste préparée par le serveur) ou, à défaut, depuis le résumé lui-même
  function inAbstract(m, it, theme) {
    const mots = it.mots && it.mots[theme];
    if (Array.isArray(mots)) return mots.reduce((a, w) => a.concat(m.all(w)), []);
    return it.abstractNote ? twice(m.all(it.abstractNote)) : [];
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

  const weakM = build(WEAK, EXCLUSIONS), commonM = build(COMMON, []);
  const precise = (w) => commonM.match(w)[0] !== w;
  const uniq = (a) => Array.from(new Set(a));

  // Mots repérés pour une notice (règles en tête de fichier) ; l'endroit est précisé quand ce n'est pas le titre.
  function forItem(builder, it) {
    if (!it) return [];
    const title = builder.match(it.title || '');
    const tags = uniq((it.tags || []).reduce((a, t) => a.concat(builder.match(t)), [])).filter((w) => !title.includes(w));
    const abs = inAbstract(builder, it, 'ddrs');
    const sure = title.concat(tags.map((w) => w + ' (mots-clés)'));
    if (sure.length) return sure;
    const book = it.itemType === 'bookSection' ? builder.match(it.bookTitle || '') : [];
    if (book.length) return book.map((x) => x + ' (ouvrage)');
    const absU = uniq(abs).map((w) => w + ' (résumé)');
    if (abs.length >= 2 && abs.some(precise)) return absU;
    // mots ambigus du titre : il faut un autre indice
    const weak = weakM.match(it.title || '');
    if (weak.length >= 1 && (absU.length || builder.match(it.publicationTitle || '').length)) {
      return weak.concat(absU, builder.match(it.publicationTitle || '').map((w) => w + ' (revue)'));
    }
    return [];
  }

  const api = { build, norm, state, forItem, inAbstract, twice, TERMS_FR, TERMS_EN, WEAK, COMMON, EXCLUSIONS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.DDRS = api;
})(typeof self !== 'undefined' ? self : this);
