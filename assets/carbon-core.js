/* Estimation du bilan carbone du déplacement d'une communication (fonctions pures, testables hors navigateur).
   C'est un ORDRE DE GRANDEUR, pas un bilan officiel : distance à vol d'oiseau entre le laboratoire et la ville de la manifestation,
   majorée selon le mode, aller-retour, multipliée par un facteur d'émission par passager-kilomètre.
   Les valeurs ci-dessous sont à revérifier périodiquement (voir README, section « Estimation carbone »). */
(function (root) {
  'use strict';

  // Point de départ : campus de Guyancourt (UVSQ)
  const ORIGIN = { name: 'Guyancourt', lat: 48.77, lon: 2.07 };

  // Facteurs d'émission, en g CO2e par passager.km (voiture : par km et par véhicule).
  // Avion : avec traînées de condensation (effet hors CO2), par tranche de distance aller simple.
  // Sources : Base Empreinte ADEME telle que reprise par Labos 1point5 / GES 1point5 (avion : 258, 187, 152 ; voiture : 233 ; données ADEME 2019),
  // et ADEME Base Empreinte v23.5 (train grande ligne : 5,92 ; autocar : 33 environ). Année de référence : voir `FACTORS.version`.
  const FACTORS = {
    version: 'ADEME / Labos 1point5 (valeurs 2019-2023, à revérifier)',
    avion: [{ upTo: 1000, g: 258 }, { upTo: 3500, g: 187 }, { upTo: Infinity, g: 152 }],
    train: 5.92,
    voiture: 233,     // par véhicule : on compte un véhicule par voyageur (hypothèse prudente, conducteur seul)
    commun: 33,       // autocar / bus longue distance
  };

  // Rapport entre distance réelle du trajet et distance à vol d'oiseau (hypothèses)
  const DETOUR = { avion: 1.05, train: 1.2, voiture: 1.2, commun: 1.2 };

  const MODES = {
    avion: 'Avion',
    train: 'Train',
    voiture: 'Voiture',
    commun: 'Autocar, bus',
    aucun: 'À distance (pas de déplacement)',
    inconnu: 'Je ne sais pas',
  };

  // Pays où le train est une option plausible depuis la région parisienne (Europe, Royaume-Uni compris)
  const RAIL = new Set('FR BE NL LU DE CH AT IT ES PT GB IE DK SE NO FI PL CZ SK HU SI HR RO BG GR LT LV EE'.split(' '));

  const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();

  function haversine(a, b) {
    const R = 6371, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  // data : contenu de assets/carbon-villes.json. → { lat, lon, name, approx } ou null
  function locate(data, country, city) {
    const cc = String(country || '').toUpperCase();
    const entry = data && data.c && data.c[cc];
    if (!entry) return null;
    let k = norm(city);
    const alias = data.a && data.a[cc] && data.a[cc][k];
    if (alias) k = alias;
    // « Lyon 3e », « Paris La Défense » : on essaie le nom entier, puis ses premiers mots
    const parts = k.split(' ');
    for (let n = parts.length; n >= 1 && k; n--) {
      const cand = parts.slice(0, n).join(' ');
      const hit = entry.v.find((r) => r[0] === cand);
      if (hit) return { lat: hit[1], lon: hit[2], name: hit[0], approx: false };
      const al = data.a && data.a[cc] && data.a[cc][cand];
      if (al) { const h2 = entry.v.find((r) => r[0] === al); if (h2) return { lat: h2[1], lon: h2[2], name: h2[0], approx: false }; }
    }
    return { lat: entry.cap[1], lon: entry.cap[2], name: entry.cap[0], approx: true };
  }

  const avionG = (km) => FACTORS.avion.find((b) => km <= b.upTo).g;

  // kg CO2e pour un mode, une distance à vol d'oiseau aller simple (km), un nombre de voyageurs ; aller-retour compris
  function kgFor(mode, km, persons) {
    const real = km * (DETOUR[mode] || 1);
    let g;
    if (mode === 'avion') g = avionG(km);
    else if (mode === 'train') g = FACTORS.train;
    else if (mode === 'voiture') g = FACTORS.voiture;
    else if (mode === 'commun') g = FACTORS.commun;
    else return 0;
    return (g * real * 2 * persons) / 1000;
  }

  // Modes plausibles pour une distance et un pays (sert à la suggestion et à la fourchette)
  function plausible(km, country) {
    const cc = String(country || '').toUpperCase();
    const rail = RAIL.has(cc) && km <= 2000;
    const out = [];
    if (rail) out.push('train');
    if (rail && km <= 1500) out.push('voiture');
    if (km >= 300 || !rail) out.push('avion');
    return out;
  }

  function suggestMode(km, country) {
    const cc = String(country || '').toUpperCase();
    if (km < 80) return 'commun';
    if (RAIL.has(cc) && km <= 1200) return 'train';
    return 'avion';
  }

  // params : { data, country, city, mode ('', avion, train, voiture, commun, aucun, inconnu), persons }
  // → null si le lieu est inconnu ; sinon { km, mode, kg, kgMax, approx, place, persons, range }
  function estimate(p) {
    const persons = Math.min(50, Math.max(1, Math.round(+p.persons || 1)));
    const to = locate(p.data, p.country, p.city);
    if (!to) return null;
    const km = Math.round(haversine(ORIGIN, to));
    let mode = MODES[p.mode] ? p.mode : 'inconnu';
    const base = { km, persons, approx: to.approx, place: to.name, suggested: suggestMode(km, p.country) };
    if (mode === 'aucun') return Object.assign(base, { mode, kg: 0, kgMax: 0, range: false });
    if (mode === 'inconnu') {
      const ms = plausible(km, p.country).map((m) => ({ m, v: kgFor(m, km, persons) })).sort((a, b) => a.v - b.v);
      const lo = ms[0], hi = ms[ms.length - 1];
      return Object.assign(base, { mode, kg: lo.v, kgMax: hi.v, range: Math.round(hi.v) !== Math.round(lo.v), minMode: lo.m, maxMode: hi.m });
    }
    const kg = kgFor(mode, km, persons);
    return Object.assign(base, { mode, kg, kgMax: kg, range: false });
  }

  // Écriture lisible : « 450 kg CO₂e » ou « 1,2 t CO₂e »
  function format(kg) {
    if (!(kg > 0)) return '0 kg CO₂e';
    if (kg < 10) return (Math.round(kg * 10) / 10).toString().replace('.', ',') + ' kg CO₂e';
    if (kg < 1000) return String(kg < 100 ? Math.round(kg) : Math.round(kg / 10) * 10) + ' kg CO₂e';
    return (Math.round(kg / 100) / 10).toString().replace('.', ',') + ' t CO₂e';
  }

  // Valeurs enregistrées dans le bloc [DLAB] (entiers, jamais de saisie libre)
  function dlabLines(e) {
    if (!e) return [];
    const l = ['carbon_mode: ' + e.mode, 'carbon_km: ' + e.km, 'carbon_persons: ' + e.persons, 'carbon_kg: ' + Math.round(e.kg)];
    if (e.range) l.push('carbon_kg_max: ' + Math.round(e.kgMax));
    if (e.approx) l.push('carbon_approx: yes');
    return l;
  }

  const api = { ORIGIN, FACTORS, DETOUR, MODES, norm, haversine, locate, kgFor, plausible, suggestMode, estimate, format, dlabLines };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CarbonCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
