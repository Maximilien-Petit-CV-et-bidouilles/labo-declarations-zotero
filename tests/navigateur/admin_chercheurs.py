from commun import *
import subprocess,time,json
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['node',ICI+'/serveurs/chercheurs.js']); time.sleep(1.2)
STUB="""window.netlifyIdentity=(function(){const h={};let u={email:'admin@labo.fr',jwt:async()=>'tok'};return {on:(e,f)=>{h[e]=f},init:()=>{setTimeout(()=>h.init&&h.init(u),10)},currentUser:()=>u,open:()=>{},close:()=>{},logout:()=>{}}})();"""
axe=AXE
ok=lambda c,m:print(('OK  ' if c else 'FAIL'),m)
try:
  with sync_playwright() as p:
    b=p.chromium.launch()
    def page(w=1280):
        ctx=b.new_context(viewport={'width':w,'height':900}); pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.on('dialog',lambda d:d.accept())
        def route(r):
            u=r.request.url
            if 'identity.netlify.com' in u: return r.fulfill(body=STUB,content_type='application/javascript')
            if not u.startswith('http://localhost:8811'): return r.abort()
            r.continue_()
        pg.route('**/*',route); return pg,errs
    pg,errs=page(); pg.goto('http://localhost:8811/admin-chercheurs.html'); pg.wait_for_selector('#rows tr'); pg.wait_for_timeout(300)
    ok(pg.locator('#rows tr').count()==28,'28 lignes (secours)'); ok(not pg.locator('#banner').is_hidden(),'bandeau secours'); ok(not pg.locator('#initBtn').is_hidden(),'bouton init')
    r=pg.evaluate('window.__ax=0') ; pg.add_script_tag(content=axe); v=pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+":"+v.nodes.length))'); ok(v==[],'axe '+str(v))
    pg.click('#initBtn'); pg.wait_for_timeout(500); ok(pg.locator('#banner').is_hidden(),'initialisé'); ok(pg.inner_text('#hist').count('Initialisation')>=0 and pg.locator('#hist li').count()==1,'1 version')
    # ajout invalide
    pg.click('#add'); pg.fill('#f_nom','Zoé Nouvelle'); pg.fill('#f_orcid','0000-0000-0000-0002'); pg.click('#edOk'); pg.wait_for_timeout(400)
    ok(not pg.locator('#edErrs').is_hidden() and 'ORCID' in pg.inner_text('#edErrs'),'erreur ORCID: '+pg.inner_text('#edErrs'))
    # valide
    pg.fill('#f_orcid','0000-0002-1825-0097'); pg.fill('#f_idhal','https://cv.hal.science/zoe-nouvelle'); pg.click('#edOk'); pg.wait_for_timeout(400)
    ok(pg.locator('#editor').is_hidden(),'éditeur fermé'); ok(not pg.locator('#pending').is_hidden(),'bandeau modifications'); ok(pg.locator('#rows tr').count()==29,'29 lignes')
    pg.fill('#note','arrivée de Zoé'); pg.click('#save'); pg.wait_for_timeout(600)
    ok('enregistrée' in pg.inner_text('#msg'),'enregistré: '+pg.inner_text('#msg')); ok(pg.locator('#pending').is_hidden(),'plus de modif en attente'); ok(pg.locator('#hist li').count()==2,'2 versions')
    # doublon
    pg.click('#add'); pg.fill('#f_nom','zoe nouvelle'); pg.click('#edOk'); pg.wait_for_timeout(400); ok('déjà' in pg.inner_text('#edErrs'),'doublon refusé'); pg.click('#edCancel')
    # collision de signatures
    pg.click('#add'); pg.fill('#f_nom','Zélie Nouvelle'); pg.click('#edOk'); pg.wait_for_timeout(400)
    ok(not pg.locator('#edWarns').is_hidden() and 'Zoé Nouvelle' in pg.inner_text('#edWarns'),'avertissement collision'); ok(pg.locator('#rows tr').count()==29,'pas encore ajoutée'); pg.click('#edCancel')
    # archiver
    pg.locator('[data-toggle]').first.click(); pg.wait_for_timeout(200); ok('Archivé' in pg.inner_text('#rows'),'archivé'); ok(not pg.locator('#pending').is_hidden(),'modif en attente')
    pg.click('#save'); pg.wait_for_timeout(600); ok(pg.locator('#hist li').count()==3,'3 versions')
    pg.select_option('#fState','archive'); ok(pg.locator('#rows tr').count()==1,'filtre archivés'); pg.select_option('#fState','')
    # restauration de la version 2
    pg.locator('#hist [data-restore]').nth(1).click(); pg.wait_for_timeout(700); ok(pg.locator('#rows .tag.off').count()==0,'restaurée: plus d\'archivé'); ok(pg.locator('#hist li').count()==4,'4 versions')
    # recherche
    pg.fill('#fSearch','nouvelle'); ok(pg.locator('#rows tr').count()==1,'recherche'); pg.fill('#fSearch','')
    # années d'arrivée : collage d'une liste, puis enregistrement ; absentes de l'export
    nom=pg.locator('#rows .title').first.inner_text()
    pg.click('summary'); pg.fill('#paste',nom+' ; 2019\nPersonne Inconnue ; 2020'); pg.click('#pasteOk'); pg.wait_for_timeout(500)
    res=pg.inner_text('#pasteRes'); ok('1 fiche(s) remplie(s)' in res and 'Personne Inconnue' in res,'collage: '+res)
    ok('1 fiche(s) modifiée(s)' in pg.inner_text('#pendingTxt'),'une seule fiche modifiée: '+pg.inner_text('#pendingTxt'))
    pg.click('#save'); pg.wait_for_timeout(600); ok('2019' in pg.locator('#rows tr').first.inner_text(),'année enregistrée')
    pg.locator('[data-edit]').first.click(); ok(pg.input_value('#f_arrivee')=='2019','année dans la fiche'); pg.fill('#f_arrivee','19'); pg.click('#edOk'); pg.wait_for_timeout(400)
    ok('arrivée' in pg.inner_text('#edErrs'),'année invalide refusée'); pg.click('#edCancel')
    pg.route('**/admin-items',lambda r:r.fulfill(json={'complete':True,'items':[{'key':'K1','title':'Article ancien inventé','date':'2015','creators':[{'firstName':nom.split(' ')[0],'lastName':' '.join(nom.split(' ')[1:]),'creatorType':'author'}],'zoteroUrl':'https://www.zotero.org/groups/1/items/K1'}]}))
    pg.click('#oldRun'); pg.wait_for_timeout(500); t=pg.inner_text('#oldRes'); ok('Article ancien inventé' in t and 'avant l’arrivée' in t,'liste des notices anciennes: '+t)
    pg.add_script_tag(content=axe); v=pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+":"+v.nodes.length))'); ok(v==[],'axe collage et liste '+str(v))
    with pg.expect_download() as d: pg.click('#exportJson')
    ok('arrivee' not in open(d.value.path(),encoding='utf-8').read(),'export sans les années d\'arrivée')
    v=pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+":"+v.nodes.length))'); ok(v==[],'axe après usage '+str(v))
    pg.click('#add'); v=pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+":"+v.nodes.length))'); ok(v==[],'axe éditeur ouvert '+str(v))
    ok(errs==[],'pas d\'erreur JS '+str(errs))
    # mobile
    pm,e2=page(375); pm.goto('http://localhost:8811/admin-chercheurs.html'); pm.wait_for_selector('#rows tr'); pm.wait_for_timeout(300)
    ok(pm.evaluate('document.documentElement.scrollWidth<=window.innerWidth'),'pas de débordement mobile'); pm.add_script_tag(content=axe)
    pm.screenshot(path='/tmp/arr375.png',full_page=False); pm.click('summary'); ok(pm.evaluate('document.documentElement.scrollWidth<=window.innerWidth'),'collage ouvert sans débordement'); pm.screenshot(path='/tmp/arr375b.png')
    pp,e3=page(320); pp.goto('http://localhost:8811/admin-chercheurs.html'); pp.wait_for_selector('#rows tr'); pp.click('summary'); ok(pp.evaluate('document.documentElement.scrollWidth<=window.innerWidth'),'320 sans débordement')
    pg.screenshot(path='/tmp/arr1280.png'); pm.click('summary')
    v=pm.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+":"+v.nodes.length))'); ok(v==[],'axe mobile '+str(v)); ok(e2==[],'JS mobile')
    b.close()
finally: srv.terminate()
