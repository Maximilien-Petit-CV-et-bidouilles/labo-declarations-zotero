# Corrections de l'audit d'accessibilité : fenêtre de connexion, formulaires, gris, tableau, auteurs, plan du site.
from commun import *
import subprocess, time, glob
from playwright.sync_api import sync_playwright
P = 8842
srv = subprocess.Popen(['python3', '-m', 'http.server', str(P), '--directory', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
# Imitation du module de connexion : même structure de fenêtre (cadre, dialogue, champs, croix), sans Netlify.
STUB = """window.netlifyIdentity=(function(){const h={};let f=null;const emit=e=>(h[e]||[]).forEach(x=>x());return {on:(e,x)=>(h[e]=h[e]||[]).push(x),init:()=>{setTimeout(()=>(h.init||[]).forEach(x=>x(window.__connecte?{email:'a@b.fr',jwt:async()=>'t'}:null)),10)},currentUser:()=>window.__connecte?{email:'a@b.fr',jwt:async()=>'t'}:null,setLocale:l=>{window.__langue=l},logout:()=>{},
open:()=>{f=document.createElement('iframe');f.id='netlify-identity-widget';document.body.append(f);f.contentDocument.body.innerHTML='<div role="dialog"><div class="modalContent"><button class="btnClose">x</button><form><input type="email"><input type="password"><button>Connexion</button></form></div></div>';f.contentDocument.querySelector('.btnClose').onclick=()=>window.netlifyIdentity.close();emit('open')},
close:()=>{if(f){f.remove();f=null;emit('close')}}}})();"""
A = lambda f, l: {'creatorType': 'author', 'firstName': f, 'lastName': l}
items = [{'key': 'K0000001', 'version': 1, 'itemType': 'journalArticle', 'title': 'Étude à sept auteurs', 'date': '2025-01-01', 'year': '2025', 'creators': [A('Ana', 'Auteur%d' % i) for i in range(1, 8)], 'creatorsText': ', '.join('Auteur%d Ana' % i for i in range(1, 8)), 'flags': {'hal_create': 'yes'}}]
res = []
def chk(n, c, i=''): res.append(bool(c)); print('OK  ' if c else 'FAIL', n, '' if c else i)
with sync_playwright() as p:
    b = p.chromium.launch()
    def page(u, w=1280, connecte=False):
        pg = b.new_page(viewport={'width': w, 'height': 850}); pg.errs = []; pg.on('pageerror', lambda e: pg.errs.append(str(e)))
        if connecte: pg.add_init_script('window.__connecte=true')
        def route(r):
            x = r.request.url
            if 'identity.netlify.com' in x: return r.fulfill(body=STUB, content_type='application/javascript')
            if not x.startswith('http://localhost:%d' % P): return r.abort()
            if '/.netlify/functions/' in x: return r.fulfill(json={'items': items, 'count': 1, 'matches': {}, 'docs': []})
            return r.continue_()
        pg.route('**/*', route); pg.goto('http://localhost:%d/%s' % (P, u)); pg.wait_for_timeout(900); return pg
    def axe(pg): pg.add_script_tag(content=AXE); return pg.evaluate("axe.run().then(r=>r.violations.map(v=>v.id+':'+v.nodes.length))")
    fits = lambda pg: pg.evaluate('document.documentElement.scrollWidth-innerWidth') <= 0
    ici = "(()=>{const a=document.activeElement;return a.tagName==='IFRAME'?'dedans '+a.contentDocument.activeElement.type:'page '+a.id})()"
    # 1. fenêtre de connexion
    pg = page('admin.html'); pg.locator('#loginBtn').focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(400)
    chk('connexion : en français', pg.evaluate('window.__langue') == 'fr')
    chk('connexion : curseur dans la fenêtre', pg.evaluate(ici) == 'dedans email', pg.evaluate(ici))
    seq = []
    for _ in range(8): pg.keyboard.press('Tab'); seq.append(pg.evaluate(ici))
    chk('connexion : le clavier reste dedans', all(s.startswith('dedans') for s in seq), seq)
    chk('connexion : fenêtre nommée', pg.evaluate("(()=>{const f=document.getElementById('netlify-identity-widget'),d=f.contentDocument;return !!(f.title&&d.title&&d.documentElement.lang==='fr'&&d.querySelector('[role=dialog]').getAttribute('aria-label')&&d.querySelector('[type=email]').getAttribute('aria-label')==='Adresse e-mail')})()"))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    chk('connexion : Échap ferme et rend le curseur', pg.evaluate(ici) == 'page loginBtn' and pg.evaluate("document.querySelectorAll('[inert],iframe').length") == 0, pg.evaluate(ici))
    chk('connexion : sans erreur', pg.errs == [], pg.errs)
    # 2 à 4. formulaires
    for n, k in (('publication.html', 5), ('conference.html', 6)):
        for w in (1280, 375, 320):
            pg = page(n, w)
            chk(f'{n} {w} titres de parties', pg.locator('h2.f-section-title').count() == k)
            chk(f'{n} {w} pas de débordement', fits(pg)); v = axe(pg); chk(f'{n} {w} axe', v == [], v)
            pg.screenshot(path=OUT + f'rgaa_{n[:-5]}{w}.png', full_page=True)
    pg = page('publication.html')
    chk('format écrit dans l’intitulé', 'ex. 1234-5678' in pg.get_by_label('ISSN').evaluate("e=>e.labels[0].textContent"))
    chk('DOI : nom court', pg.locator('#doi').evaluate("e=>e.labels[0].textContent.trim()") == 'DOI (facultatif)')
    pg.click('#doi-prefill'); chk('DOI : erreur toujours affichée', 'DOI' in pg.text_content('#err-doi'))
    # 6 et 7. collaborations
    pg = page('collaborations.html'); chk('classement : en-têtes', pg.locator('#top th').all_text_contents() in (['Chercheurs', 'Publications'], []) and 'a89e8d' not in pg.content())
    # 8. auteurs
    for n, visibles in (('suivi.html', 6), ('admin.html', 4)):
        for w in (1280, 320):
            pg = page(n, w, connecte=n == 'admin.html')
            bt = pg.locator('button.more-auth').first
            if not bt.count(): chk(f'{n} {w} bouton auteurs', False, 'absent'); continue
            cell = bt.locator('xpath=..'); chk(f'{n} {w} auteurs repliés', 'Auteur7' not in cell.inner_text(), cell.inner_text())
            bt.focus(); pg.keyboard.press('Enter'); chk(f'{n} {w} dépliés au clavier', 'Auteur7' in cell.inner_text() and bt.get_attribute('aria-expanded') == 'true', cell.inner_text())
            cell.scroll_into_view_if_needed(); pg.screenshot(path=OUT + f'rgaa_auteurs_{n[:-5]}{w}.png')
    # 9. plan du site
    for w in (1280, 375, 320):
        pg = page('plan.html', w); chk(f'plan {w} pas de débordement', fits(pg)); v = axe(pg); chk(f'plan {w} axe', v == [], v); pg.screenshot(path=OUT + f'rgaa_plan{w}.png', full_page=True)
    sans = [f for f in glob.glob(ROOT + '/*.html') if '<a href="/plan.html"' not in open(f, encoding='utf-8').read()]
    chk('lien Plan du site sur toutes les pages', sans == [], sans)
    b.close()
srv.terminate(); print('TOTAL', sum(res), '/', len(res))
