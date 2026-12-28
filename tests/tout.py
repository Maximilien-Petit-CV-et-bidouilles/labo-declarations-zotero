#!/usr/bin/env python3
"""Lance toutes les vérifications du site : tests automatiques, fonctions, navigateur.   Usage : python3 tests/tout.py [mot…]
Avec un ou plusieurs mots, seules les suites dont le nom les contient sont lancées (python3 tests/tout.py import suivi).
Services extérieurs simulés : aucun appel à Zotero, HAL, OpenAlex, Crossref, Mir@bel, BnF, Sudoc ou theses.fr."""
import glob, os, re, subprocess, sys, time

ICI = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(ICI); mots = sys.argv[1:]
MAUVAIS = re.compile(r"^\s*(?:FAIL|KO)\b|Traceback|^not ok|ECHECS:? \[[^\]]|AssertionError|TimeoutError", re.M)


def lance(nom, commande):
    t = time.time()
    try: r = subprocess.run(commande, cwd=ROOT, capture_output=True, text=True, timeout=400); sortie, code = r.stdout + r.stderr, r.returncode
    except subprocess.TimeoutExpired as e: sortie, code = str(e), 1
    ennuis = [l for l in sortie.split('\n') if MAUVAIS.search(l)]
    if nom == 'navigateur/toutes_les_pages': ennuis += [l for l in sortie.split('\n') if 'axe [' in l and 'axe [] | débord 0 | erreurs JS []' not in l]
    ok = not code and not ennuis; print(('OK   ' if ok else 'ÉCHEC'), f'{nom:38}', f'{time.time() - t:5.0f} s', flush=True)
    for l in ([] if ok else ennuis[:8] or sortie.strip().split('\n')[-5:]): print('        ', l[:300])
    return ok


suites = [('tests automatiques (npm test)', ['npm', 'test', '--silent'])]
suites += [('fonctions/' + os.path.basename(f)[:-3], ['node', f]) for f in sorted(glob.glob(ICI + '/fonctions/*.js'))]
suites += [('navigateur/' + os.path.basename(f)[:-3], [sys.executable, f]) for f in sorted(glob.glob(ICI + '/navigateur/*.py')) if not f.endswith('commun.py')]
suites = [s for s in suites if not mots or any(m in s[0] for m in mots)]
resultats = [lance(*s) for s in suites]
print(f'\n{sum(resultats)} suite(s) correcte(s) sur {len(resultats)}'); sys.exit(0 if resultats and all(resultats) else 1)
