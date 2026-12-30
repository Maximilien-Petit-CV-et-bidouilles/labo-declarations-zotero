// Posts LinkedIn : lecture du lien collé par l'administrateur, date, adresses. Partagé par les pages et les fonctions.
// La date se lit dans le numéro du post (les bits de poids fort sont l'heure de publication, en millisecondes).
(function (root) {
  var URN = /urn(?::|%3A)li(?::|%3A)(activity|share|ugcPost)(?::|%3A)(\d{15,20})/i;   // lien « feed/update » ou code « Intégrer »
  var POSTS = /\/posts\/[^\s"'?#]*?-(activity|share|ugcPost)-(\d{15,20})/i;            // lien « Copier le lien du post »
  var TYPES = { activity: 'activity', share: 'share', ugcpost: 'ugcPost' };

  // Texte collé → { id, urn } ou null. Seuls le type et le numéro sont gardés.
  function parse(text) {
    var s = String(text == null ? '' : text);
    if (!/linkedin\.com|^\s*urn:li:/i.test(s)) return null;
    var m = URN.exec(s) || POSTS.exec(s);
    if (!m) return null;
    return { id: m[2], urn: 'urn:li:' + TYPES[m[1].toLowerCase()] + ':' + m[2] };
  }
  // → 'AAAA-MM-JJ' (heure de Paris) ou '' si le numéro ne donne pas une date plausible.
  function date(id) {
    var ms = Number(BigInt(id) >> BigInt(22));
    if (!(ms > Date.UTC(2010, 0, 1) && ms < Date.now() + 864e5)) return '';
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  }
  var api = {
    parse: parse, date: date,
    page: function (urn) { return 'https://www.linkedin.com/feed/update/' + urn; },
    embed: function (urn) { return 'https://www.linkedin.com/embed/feed/update/' + urn; },
    jour: function (d) { return d ? new Date(d + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : ''; }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LinkedinCore = api;
})(this);
