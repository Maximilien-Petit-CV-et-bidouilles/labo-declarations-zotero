from commun import *
import subprocess,time
from playwright.sync_api import sync_playwright
# Posts LinkedIn : ajout et retrait dans l'Admin, page Actualités. LinkedIn est simulé : rien n'en est chargé avant le clic.
srv=subprocess.Popen(['node',ICI+'/serveurs/linkedin.js']); time.sleep(1.2); U='http://localhost:8813'; res=[]
STUB="""window.netlifyIdentity=(function(){const h={};let u={email:'admin@labo.fr',jwt:async()=>'tok'};return {on:(e,f)=>{h[e]=f},init:()=>{setTimeout(()=>h.init&&h.init(u),10)},currentUser:()=>u,open:()=>{},close:()=>{},logout:()=>{u=null;h.logout()}}})();"""
def ok(c,m): res.append(bool(c)); print('OK  ' if c else 'FAIL',m)
ID='7539339848420343808'
try:
  with sync_playwright() as p:
    b=p.chromium.launch()
    def page(w):
        pg=b.new_page(viewport={'width':w,'height':900}); errs=[]; dehors=[]; pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('dialog',lambda d:d.accept())
        def route(r):
            x=r.request.url
            if 'identity.netlify.com' in x: return r.fulfill(body=STUB,content_type='application/javascript')
            if x.startswith(U): return r.continue_()
            dehors.append(x)
            if 'linkedin.com/embed/' in x: return r.fulfill(body='<!doctype html><html lang="fr"><title>Post simulé</title><main><h1>Post simulé</h1></main></html>',content_type='text/html')
            r.abort()
        pg.route('**/*',route); return pg,errs,dehors
    ax=lambda g:(g.evaluate(AXE),g.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+" "+v.nodes[0].target))'))[1]
    fits=lambda g:g.evaluate('document.documentElement.scrollWidth<=innerWidth')
    for w in (1280,375,320):
        pg,errs,_=page(w); pg.goto(U+'/admin-linkedin.html'); pg.wait_for_selector('#form'); pg.wait_for_timeout(300)
        pg.fill('#lien','https://exemple.fr'); pg.fill('#titre','Essai'); pg.click('#form [type=submit]'); ok('non reconnu' in pg.inner_text('#msg'),f'{w} mauvais lien refusé')
        pg.fill('#lien','https://www.linkedin.com/feed/update/urn:li:activity:'+ID); pg.fill('#titre','Soutenance de thèse de Camille Exemple'); pg.click('#form [type=submit]'); pg.wait_for_timeout(400)
        ok(pg.locator('#list > li').count()==1 and 'décembre 2026' in pg.inner_text('#list'),f'{w} ajouté, daté'); ok(fits(pg),f'{w} admin ne déborde pas'); v=ax(pg); ok(v==[],f'{w} axe admin {v}'); pg.screenshot(path=OUT+f'admin_linkedin{w}.png',full_page=True)
        pub,e2,dehors=page(w); pub.goto(U+'/actualites.html'); pub.wait_for_selector('#posts > li')
        ok(not any('linkedin' in x for x in dehors) and pub.locator('iframe').count()==0,f'{w} rien de LinkedIn avant le clic'); pub.screenshot(path=OUT+f'actualites{w}.png',full_page=True)
        pub.click('#posts button'); pub.wait_for_timeout(500)
        ok(pub.locator('iframe').get_attribute('src')=='https://www.linkedin.com/embed/feed/update/urn:li:activity:'+ID and any('linkedin.com/embed' in x for x in dehors),f'{w} post chargé au clic')
        ok('Rien ne s’affiche' in pub.inner_text('#posts') and pub.locator('.aide a').get_attribute('href').endswith(ID),f'{w} phrase d’aide sous le cadre'); pub.screenshot(path=OUT+f'actualites_post{w}.png',full_page=True)
        ok(pub.locator('iframe').get_attribute('title').startswith('Post LinkedIn : Soutenance') and pub.evaluate('document.activeElement.tagName')=='IFRAME',f'{w} cadre nommé, focus'); ok(fits(pub),f'{w} page ne déborde pas'); v=ax(pub); ok(v==[],f'{w} axe page {v}')
        # page Presse : une ligne, puis le post dans une fenêtre
        pr,e3,d3=page(w); pr.route('**/.netlify/functions/presse',lambda r:r.fulfill(json={'fiches':{}})); pr.goto(U+'/presse.html'); pr.wait_for_selector('#actu:not([hidden])'); pr.wait_for_selector('#list > li')
        ok('Camille Exemple' in pr.inner_text('#actu') and pr.locator('#actu-pages').is_hidden() and not any('linkedin' in x for x in d3),f'{w} Presse : ligne, rien de LinkedIn'); ok(fits(pr),f'{w} Presse ne déborde pas'); v=ax(pr); ok(v==[],f'{w} axe Presse {v}'); pr.screenshot(path=OUT+f'presse_actu{w}.png')
        pr.focus('#actu-list button'); pr.keyboard.press('Enter'); ok(pr.locator('#post').is_visible() and pr.locator('#post iframe').count()==0 and pr.evaluate('document.activeElement.id')=='post-load',f'{w} Presse : fenêtre ouverte, rien de chargé'); v=ax(pr); ok(v==[],f'{w} axe fenêtre {v}'); pr.screenshot(path=OUT+f'presse_fenetre{w}.png')
        pr.keyboard.press('Enter'); pr.wait_for_timeout(500); ok(pr.locator('#post iframe').get_attribute('src').endswith(ID) and fits(pr),f'{w} Presse : post chargé'); v=ax(pr); ok(v==[],f'{w} axe fenêtre avec post {v}')
        ok(pr.locator('#post-aide').is_visible() and pr.locator('#post-aide a').get_attribute('href').endswith(ID) and pr.locator('#post-lien').is_hidden(),f'{w} Presse : phrase d’aide, un seul lien'); pr.screenshot(path=OUT+f'presse_aide{w}.png')
        pr.click('#post-close'); pr.wait_for_function("!document.querySelector('#post iframe')"); ok(pr.locator('#post').is_hidden() and pr.locator('#post iframe').count()==0 and pr.evaluate('document.activeElement.dataset.i')=='0',f'{w} Presse : fermée, retour au bouton')
        pr.click('#actu-list button'); pr.keyboard.press('Escape'); ok(pr.locator('#post').is_hidden() and e3==[],f'{w} Presse : Échap, JS {e3}')
        # quatre posts : deux pages
        for i in range(1,4): pg.fill('#lien','https://www.linkedin.com/feed/update/urn:li:activity:%d'%(7400000000000000000+i)); pg.fill('#titre','Ancien post inventé %d'%i); pg.click('#form [type=submit]'); pg.wait_for_timeout(300)
        pr.reload(); pr.wait_for_selector('#actu:not([hidden])'); pr.wait_for_selector('#list > li')
        ok(pr.locator('#actu-list li').count()==3 and pr.inner_text('#actu-page')=='1 sur 2' and pr.locator('#actu-prec').is_disabled() and fits(pr),f'{w} Presse : trois posts, page 1 sur 2'); v=ax(pr); ok(v==[],f'{w} axe bloc {v}'); pr.screenshot(path=OUT+f'presse_bloc{w}.png')
        pr.focus('#actu-suiv'); pr.keyboard.press('Enter'); ok(pr.locator('#actu-list li').count()==1 and pr.inner_text('#actu-page')=='2 sur 2' and pr.evaluate('document.activeElement.id')=='actu-prec',f'{w} Presse : page 2, focus gardé')
        pr.click('#actu-list button'); ok(pr.inner_text('#post-t')=='Ancien post inventé 1',f'{w} Presse : bon post ouvert'); pr.click('#post-close')
        for i in range(3): pg.locator('#list [data-del]').last.click(); pg.wait_for_timeout(300)
        pg.click('#list [data-del]'); pg.wait_for_timeout(400); ok(pg.locator('#list > li').count()==0 and 'Aucun post' in pg.inner_text('#info'),f'{w} retiré')
        pub.reload(); pub.wait_for_timeout(600); ok('Aucun post' in pub.inner_text('#msg'),f'{w} page vide'); pr.reload(); pr.wait_for_selector('#list > li'); pr.wait_for_timeout(500); ok(pr.locator('#actu').is_hidden(),f'{w} Presse sans post : pas de ligne'); ok(errs==[] and e2==[],f'{w} JS {errs} {e2}')
    b.close()
finally: srv.terminate()
print(sum(res),'/',len(res)); raise SystemExit(0 if all(res) else 1)
