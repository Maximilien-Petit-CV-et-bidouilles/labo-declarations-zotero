// Page « presse » : contenu relevé sur les fiches officielles des chercheurs (https://www.larequoi.uvsq.fr/chercheurs), le 28/12/2026.
// Règle : rien d'autre que ce qui figure sur ces fiches. Pas de thème sur la fiche → liste vide. Seule la ponctuation et l'orthographe sont corrigées.
// [civilité, prénom, nom, statut, adresse de la fiche, thèmes, autre prénom d'usage (recherche seulement)]
(function (root) {
  const SITE = 'https://www.larequoi.uvsq.fr/';
  const S = { MCF: ['Maître de conférences', 'Maîtresse de conférences'], PR: ['Professeur des universités', 'Professeure des universités'], EC: ['Enseignant chercheur', 'Enseignante chercheuse'], CH: ['Chercheur', 'Chercheuse'], ATER: ['ATER', 'ATER'] };
  // Ce que chacun accepte ou refuse, d'après sa propre réponse. Pas de réponse → ne rien écrire : le format s'affiche « à confirmer ».
  // Exemple : 'm-prenom-nom': { oui: ['presse', 'radio'], non: ['tv'] },
  const FORMATS = { presse: 'Interview presse écrite', radio: 'Radio, podcast', tv: 'Plateau TV', video: 'Vidéo en ligne', article: 'Article, tribune', conference: 'Conférence ou débat grand public' };
  const REPONSES = {
  };
  const FICHES = [
    ['M', 'Philippe', 'Accard', 'MCF', 'm-philippe-accard', ['Auto-organisation', 'Changement', 'Complexité']],
    ['M', 'Khalil', 'Ait Said', 'MCF', 'm-khalil-ait-said', ['Gestion des ressources humaines', 'Comportements organisationnels', 'RSE', 'Leadership']],
    ['M', 'Mourad', 'Attarça', 'MCF', 'm-mourad-attarca', ['Stratégie politique des entreprises', 'Éthique et responsabilité sociale des entreprises', 'Management public et conduite du changement']],
    ['F', 'Darine', 'Azzam', 'EC', 'mme-darine-azzam', ['Gestion de crise', 'Management de la résilience', 'Conformité institutionnelle des organisations et le développement durable', 'Gestion des parties prenantes', 'Transfert de connaissances et l’amélioration continue']],
    ['F', 'Anne-Marie', 'Bartoli', 'PR', 'mme-anne-marie-bartoli', ['Management public et non marchand', 'Coordination dans les systèmes de santé', 'Management international et interculturel', 'Responsabilité sociale des entreprises et des organisations', 'Gestion du changement et de l’innovation', 'Management responsable et intégré'], 'Annie'],
    ['M', 'Mohammed', 'Chergui-Darif', 'MCF', 'm-mohammed-chergui-darif', ['Stratégie, innovation et transformation des organisations', 'Transformation numérique et intelligence artificielle', 'Innovation collaborative et coordination des parties prenantes', 'Création de valeur, responsabilité et performance durable', 'Smart cities, territoires intelligents et transitions durables']],
    ['M', 'Hervé', 'Chomienne', 'MCF', 'm-herve-chomienne', ['Management public', 'Management d’équipe', 'Conduite du changement']],
    ['M', 'Thierry', 'Côme', 'PR', 'm-thierry-come', []],
    ['F', 'Marcella', 'Costin', 'MCF', 'mme-marcella-costin', ['Management de la santé', 'Management hospitalier', 'Logistique hospitalière']],
    ['M', 'Jean-Philippe', 'Denis', 'PR', 'm-jean-philippe-denis', ['Strategic management', 'Corporate governance and control', 'Epistemology of management research', 'Scientific knowledge valorisation and audiovisual publishing', 'Hip-Hop Management', 'Organisational configurations', 'Finance-strategy interface']],
    ['M', 'Younes', 'El Manzani', 'MCF', 'm-younes-el-manzani', ['Management stratégique', 'Management de la qualité', 'Entrepreneuriat et innovation']],
    ['F', 'Inès Éléna', 'Gabarret', 'CH', 'mme-ines-elena-gabarret', ['Motivation entrepreneuriale', 'Entrepreneuriat féminin', 'Entrepreneuriat social']],
    ['M', 'Philippe', 'Hermel', 'PR', 'm-philippe-hermel', ['Management du changement et de l’innovation', 'Gestion des ressources humaines', 'Management international et interculturel', 'Démarches qualité']],
    ['F', 'Zorana', 'Jerinic-Ivic', 'MCF', 'mme-zorana-jerinic', ['Compétence interculturelle', 'Rencontres de services interculturelles']],
    ['F', 'Sana', 'Kharrat', 'EC', 'mme-sana-kharrat', ['Management stratégique', 'Changement organisationnel', 'Innovation organisationnelle']],
    ['F', 'Lydie-Marie', 'Lavoisier', 'MCF', 'mme-lydie-marie-lavoisier', ['Communication persuasive', 'Politiques publiques', 'Marketing social']],
    ['F', 'Aline', 'Lemeur', 'MCF', 'mme-aline-lemeur', ['Management de la santé', 'Management et gouvernance des réseaux', 'Management de l’innovation organisationnelle']],
    ['M', 'Sylvain', 'Mbongui-Kialo', 'MCF', 'm-sylvain-mbongui-kialo', ['Management de l’innovation (technologique, sociale, numérique)', 'Entrepreneuriat', 'Développement durable et RSE']],
    ['F', 'Milie Théodora', 'Miere', 'MCF', 'mme-milie-theodora-miere', ['Communication et changements dans les organisations', 'TIC dans la sphère professionnelle et gestion de projet', 'Enjeux de l’usage des TIC dans la sphère publique']],
    ['F', 'Aimée', 'Ngalla', 'EC', 'mme-aimee-ngalla', []],
    ['M', 'Adrien', 'Passant', 'CH', 'm-adrien-passant', []],
    ['F', 'Delphine', 'Philip de St Julien', 'MCF', 'mme-delphine-philip-de-st-julien', ['Salariés « survivants »', 'Restructurations et PSE', 'Contrat psychologique, résilience']],
    ['F', 'Stela', 'Raytcheva', 'PR', 'mme-stela-raycheva', ['Management interculturel', 'Théories des organisations', 'Management du changement']],
    ['M', 'Gilles', 'Rouet', 'PR', 'm-gilles-rouet', ['Intégration et identités européennes', 'Management des établissements d’enseignement supérieur', 'Management et digital']],
    ['M', 'Karim', 'Said', 'MCF', 'm-karim-said', ['Management stratégique', 'Management international']],
    ['F', 'Jihane', 'Sebai', 'MCF', 'mme-jihane-sebai', ['Management de la santé', 'Management stratégique', 'Management public']],
    ['M', 'Simohamed', 'Semmaa', 'ATER', 'm-simohamed-semmaa', ['Territorialisation', 'Relation formation-emploi', 'Management public', 'Méta-organisations', 'Transitions durables']],
    ['F', 'Bérangère', 'Szostak', 'PR', 'mme-berangere-szostak', ['Management stratégique', 'Créativité organisationnelle', 'Innovation']],
    ['M', 'Benjamin', 'Vedel', 'MCF', 'm-benjamin-vedel', ['Processus d’incubation', 'Effectuation / bricolage', 'Résilience entrepreneuriale']],
    ['M', 'Michaël', 'Viegas-Pires', 'MCF', 'm-michael-viegas-pires', ['Management international et interculturel', 'Discours et stratégie']],
    ['F', 'Sara', 'Zirari', 'EC', 'mme-sara-zirari', ['Management des organisations', 'Économie sociale et solidaire', 'Justice sociale', 'Handicap et autodétermination', 'Participation']],
  ].map(([civ, first, last, st, url, themes, alias]) => ({ nom: first + ' ' + last, last, statut: S[st][civ === 'F' ? 1 : 0], url: SITE + url, themes, alias: alias || '', medias: REPONSES[url] || null }));

  const norm = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  // Mots équivalents : ils aident à trouver, ils ne sont jamais affichés.
  const SAME = [['ia', 'intelligence artificielle'], ['rh', 'ressources humaines'], ['rse', 'responsabilite sociale'], ['hopital', 'hopitaux', 'hospitalier', 'hospitaliere'], ['pse', 'plan social', 'plans sociaux', 'licenciement', 'licenciements', 'restructurations'],
    ['numerique', 'digital', 'tic'], ['ess', 'economie sociale et solidaire'], ['europe', 'europeen', 'europeennes'], ['strategie', 'strategique', 'strategic', 'strategy'], ['gouvernance', 'governance'], ['entreprendre', 'entrepreneur', 'entrepreneuse', 'entrepreneuriat', 'entrepreneuriale'], ['femme', 'femmes', 'feminin'], ['universite', 'universites', 'enseignement superieur'], ['ecologie', 'ecologique', 'climat', 'durable', 'durables']];
  const starts = (text, w) => (' ' + text).includes(' ' + w);
  const whole = (text, w) => (' ' + text + ' ').includes(' ' + w + ' ');
  const EMPTY = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'et', 'en', 'a', 'au', 'aux', 'un', 'une', 'sur', 'dans', 'pour']);

  // Un mot (ou une expression équivalente) est cherché en début de mot ; les sigles courts, en mot entier.
  function hit(text, w) {
    if (w.length < 4 ? whole(text, w) : starts(text, w)) return true;
    return SAME.some(g => g.includes(w) && g.some(x => whole(text, x)));
  }
  function find(list, query) {
    let q = norm(query);
    if (!q) return list.slice();
    const parts = [];
    for (const g of SAME) for (const x of g) if (x.includes(' ') && whole(q, x)) { parts.push(x); q = (' ' + q + ' ').replace(' ' + x + ' ', ' ').trim(); }
    parts.push(...q.split(' ').filter(w => w && !EMPTY.has(w)));
    if (!parts.length) return [];
    return list.filter(c => { const t = norm([c.nom, c.alias, ...c.themes].join(' ')); return parts.every(w => hit(t, w)); });
  }
  // Libellés acceptés, à confirmer (sans réponse) et refusés, toujours dans l'ordre de FORMATS.
  function medias(c) {
    const pick = k => Object.keys(FORMATS).filter(f => ((c.medias || {})[k] || []).includes(f)).map(f => FORMATS[f]);
    const oui = pick('oui'), non = pick('non');
    return { oui, attente: Object.values(FORMATS).filter(x => !oui.includes(x) && !non.includes(x)), non };
  }
  // Filtre par format : on écarte les refus, et ceux qui ont dit oui passent devant.
  function byFormat(list, f) {
    if (!FORMATS[f]) return list.slice();
    const yes = c => medias(c).oui.includes(FORMATS[f]), no = c => medias(c).non.includes(FORMATS[f]);
    return [...list.filter(yes), ...list.filter(c => !yes(c) && !no(c))];
  }
  const api = { FICHES, FORMATS, REPONSES, medias, byFormat, find, norm };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PresseCore = api;
})(this);
