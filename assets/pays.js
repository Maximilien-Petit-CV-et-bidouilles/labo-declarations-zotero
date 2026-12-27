/* Liste des pays (code ISO à deux lettres, nom en français), la France d'abord. Partagée par Conférence et « Corrections proposées ». */
(function (root) {
  'use strict';
  const ISO = ('AF ZA AL DZ DE AD AO AG SA AR AM AU AT AZ BS BH BD BB BE BZ BJ BT BY MM BO BA BW BR BN BG BF BI KH CM CA CV CL CN CY CO KM CG CD KR KP CR CI HR CU DK DJ DM EG AE EC ER ES EE SZ US ET FJ FI FR GA GM GE GH GR GD GT GN GW GQ GY HT HN HU IN ID IQ IR IE IS IL IT JM JP JO KZ KE KG KI KW LA LS LV LB LR LY LI LT LU MK MG MY MW MV ML MT MA MH MU MR MX FM MD MC MN ME MZ NA NR NP NI NE NG NO NZ OM UG UZ PK PW PS PA PG PY NL PE PH PL PT QA CF DO CZ RO GB RU RW KN LC VC WS SM ST SN RS SC SL SG SK SI SB SO SD SS LK SE CH SR SY TJ TW TZ TD TH TL TG TO TT TN TM TR TV UA UY VU VA VE VN YE ZM ZW HK MO XK ' +
    // territoires et collectivités (outre-mer français, etc.)
    'GP MQ GF RE YT NC PF PM WF BL MF PR GU VI AS MP AW AI BM KY FK FO GI GL GG JE IM MS PN SH TC VG CW SX BQ AX NU NF CK TK').split(' ');
  // noms plus simples que ceux du navigateur, plus proches des usages et du référentiel de HAL
  const NAME_FIX = { MM: 'Myanmar', CD: 'République démocratique du Congo', CG: 'Congo', PS: 'Palestine', HK: 'Hong Kong', MO: 'Macao', VA: 'Vatican', CZ: 'Tchéquie', TL: 'Timor-Leste' };
  function list() {
    let names;
    try { names = new Intl.DisplayNames(['fr'], { type: 'region' }); } catch (_) { names = null; }
    const out = [];
    ISO.forEach((c) => {
      let n = NAME_FIX[c] || '';
      if (!n) { try { n = names ? names.of(c) : ''; } catch (_) { n = ''; } }
      n = String(n || '').replace(/\s*\(.*?\)\s*/g, ' ').replace(/’/g, "'").replace(/\s+/g, ' ').trim();
      if (n && n !== c) out.push({ c, n });
    });
    out.sort((a, b) => a.n.localeCompare(b.n, 'fr'));
    return out.filter((x) => x.c === 'FR').concat(out.filter((x) => x.c !== 'FR'));
  }
  const api = { list };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PaysCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
