from commun import *
import subprocess,time
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['node',ICI+'/serveurs/presse.js']); time.sleep(1.2); U='http://localhost:8812'; res=[]
STUB="""window.netlifyIdentity=(function(){const h={};let u={email:'admin@labo.fr',jwt:async()=>'tok'};return {on:(e,f)=>{h[e]=f},init:()=>{setTimeout(()=>h.init&&h.init(u),10)},currentUser:()=>u,open:()=>{},close:()=>{},logout:()=>{u=null;h.logout()}}})();"""
def ok(c,m): res.append(bool(c)); print('OK  ' if c else 'FAIL',m)
try:
  with sync_playwright() as p:
    b=p.chromium.launch()
    def page(w=1280):
        pg=b.new_page(viewport={'width':w,'height':900}); errs=[]; said=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.on('dialog',lambda d:(said.append(d.message),d.accept() if pg.agree else d.dismiss())); pg.agree=True
        pg.route('**/*',lambda r:r.fulfill(body=STUB,content_type='application/javascript') if 'identity.netlify.com' in r.request.url else r.continue_() if r.request.url.startswith(U) else r.abort())
        return pg,errs,said
    ax=lambda g:(g.evaluate(AXE),g.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+" "+v.nodes[0].target))'))[1]
    for w in (1280,375,320):
        who='m-philippe-accard' if w==1280 else 'm-karim-said' if w==375 else 'm-gilles-rouet'
        pg,errs,said=page(w); pg.goto(U+'/admin-presse.html'); pg.wait_for_selector('#list > li'); pg.wait_for_timeout(200)
        ok(pg.locator('#list > li').count()==31,f'{w} 31 personnes'); v=ax(pg); ok(v==[],f'{w} axe {v}')
        pg.click(f'[data-edit={who}]'); ok(pg.evaluate('document.activeElement.id')=='themes' and pg.locator('[name=fmt]:checked').count()==6,f'{w} fiche ouverte'); v=ax(pg); ok(v==[],f'{w} axe fiche ouverte {v}')
        ok(pg.evaluate('document.documentElement.scrollWidth<=innerWidth'),f'{w} ne déborde pas'); pg.screenshot(path=OUT+f'admin_presse{w}.png')
        pg.fill('#themes','Thème A\n\nThème B'); pg.uncheck('[value=tv]')
        pg.agree=False; pg.click('[data-edit=m-thierry-come]'); ok(len(said)==1 and pg.input_value('#themes').startswith('Thème A'),f'{w} changement de fiche : avertissement'); pg.agree=True
        pg.fill('#q','zzz'); ok(pg.input_value('#themes').startswith('Thème A') and not pg.is_checked('[value=tv]'),f'{w} recherche : saisie gardée'); pg.fill('#q','')
        pg.click('#ed [type=submit]'); pg.wait_for_timeout(400); li=pg.locator(f'li[data-slug={who}]').inner_text()
        ok('enregistrée' in pg.inner_text('#msg') and '2 thèmes' in li and 'Plateau TV' in li and '✓ Enregistré' in li and pg.locator('#ed').count()==0,f'{w} enregistré : {li!r}')
        ok(pg.evaluate('document.activeElement.dataset.edit')==who,f'{w} retour au bouton')
        pub,e2,_=page(w); pub.goto(U+'/presse.html'); pub.wait_for_selector('#list > li'); c=pub.locator('#list > li',has_text='Thème A').first.inner_text(); ok('Refuse' in c and 'Thème B' in c,f'{w} page publique à jour')
        # erreur du serveur : la saisie reste
        pg.click(f'[data-edit={who}]'); pg.fill('#themes','\n'.join(f'T{i}' for i in range(11))); pg.click('#ed [type=submit]'); pg.wait_for_timeout(300); ok(pg.is_visible('#err') and '10' in pg.inner_text('#err') and pg.input_value('#themes').startswith('T0'),f'{w} trop de thèmes : saisie gardée')
        # retrait, puis réglages d'origine
        pg.fill('#themes','X'); pg.uncheck('#vis'); pg.click('#ed [type=submit]'); pg.wait_for_timeout(300); ok('Retiré' in pg.locator(f'li[data-slug={who}]').inner_text(),f'{w} retiré')
        pub.reload(); pub.wait_for_selector('#list > li'); ok(pub.locator('#list > li').count()==30,f'{w} absent de la page publique')
        pg.click(f'[data-edit={who}]'); pg.click('[data-origin]'); ok(pg.is_checked('#vis') and pg.locator('[name=fmt]:checked').count()==6 and 'Enregistrer' in pg.inner_text('#note'),f'{w} origine dans le formulaire'); pg.click('#ed [type=submit]'); pg.wait_for_timeout(300)
        pub.reload(); pub.wait_for_selector('#list > li'); ok(pub.locator('#list > li').count()==31 and pub.locator('.non').count()==0,f'{w} origine rétablie')
        # deux administrateurs sur la même fiche
        two,e3,_=page(w); two.goto(U+'/admin-presse.html'); two.wait_for_selector('#list > li')
        for g,t in ((pg,'Premier'),(two,'Second')): g.click(f'[data-edit={who}]'); g.fill('#themes',t); g.click('#ed [type=submit]'); g.wait_for_timeout(300)
        ok(two.is_visible('#err') and 'entre-temps' in two.inner_text('#err'),f'{w} conflit signalé')
        pg.click(f'[data-edit={who}]'); pg.click('[data-origin]'); pg.click('#ed [type=submit]'); pg.wait_for_timeout(300)
        pg.click('#logoutBtn'); ok(not pg.is_visible('#app') and pg.is_visible('#gate'),f'{w} déconnexion')
        ok(errs+e2+e3==[],f'{w} JS {errs+e2+e3}')
    b.close()
finally: srv.terminate()
print('TOTAL',sum(res),'/',len(res))
