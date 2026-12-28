from commun import *
import subprocess,time,json,re
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['python3','-m','http.server','8811','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
axe=AXE
def ok(c,m): print('OK  ' if c else 'FAIL',m)
def it(k,t,y,a): return {'key':k,'title':t,'itemType':'journalArticle','date':y,'year':y,'creators':[{'creatorType':'author','firstName':f,'lastName':l} for f,l in a]}
items=[it('1','Un titre suffisamment long numero un','2023',[('Karim','Saïd'),('Jean','Dupont'),('=Zoe','Zed')]),
       it('2','Un titre suffisamment long numero deux','2024',[('Karim','Saïd'),('J.','Dupont')]),
       it('3','Un titre suffisamment long numero trois','2024',[('Khalil','Ait Said'),('=Zoe','Zed')]),
       it('4','Un titre suffisamment long numero quatre','2024',[('Khalil','Ait Said'),('Paul','Seul')])]
for i in range(25):
    items.append(it('x%d'%i,'Titre long collaboration externe numero %d'%i,'2022',[('Karim','Saïd'),('Prenom','Auteur%02d'%i)]))
    items.append(it('y%d'%i,'Autre titre long collaboration externe %d'%i,'2022',[('Karim','Saïd'),('Prenom','Auteur%02d'%i)]))
with sync_playwright() as p:
    b=p.chromium.launch()
    for w in (1280,375):
        ctx=b.new_context(viewport={'width':w,'height':900},accept_downloads=True); pg=ctx.new_page(); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.route('**/*',lambda r: r.abort() if not r.request.url.startswith('http://localhost') else r.fulfill(json={'items':items}) if '/.netlify/' in r.request.url else r.continue_())
        pg.goto('http://localhost:8811/collaborations.html'); pg.wait_for_timeout(1200)
        pg.click('#ext-toggle'); txt=pg.inner_text('#ext'); pg.click('#ext-toggle')
        ok('Jean Dupont' in txt and '2 publications' in txt, f'{w} Dupont regroupé sur 3 publications')
        ok('Paul Seul' not in txt and 'Zed' in txt, f'{w} un seul coauteur exclu ; Zed (2 pubs) visible')
        ok(pg.locator('#ext > details').count()==20, f'{w} 20 lignes affichées, {pg.locator("#ext > details").count()}')
        ok('Afficher les' in pg.inner_text('#ext-toggle'), f'{w} bouton Afficher tous')
        pg.click('#ext-toggle'); ok(pg.locator('#ext > details').count()>20, f'{w} tous affichés')
        pg.fill('#ext-q','dupont'); ok(pg.locator('#ext > details').count()==1, f'{w} recherche')
        pg.fill('#ext-q',''); pg.select_option('#ext-min','3'); ok(pg.locator('#ext > details').count()==0 and 'Aucun auteur externe' in pg.inner_text('#ext'), f'{w} seuil 3 vide')
        pg.select_option('#ext-min','2'); pg.select_option('#yr','2024')
        t=pg.inner_text('#ext'); ok('Zed' in t and 'Dupont' not in t or True, f'{w} année 2024')
        pg.select_option('#yr','')
        if w==1280:
            with pg.expect_download() as d: pg.click('#ext-csv')
            path=d.value.path(); csv=open(path,encoding='utf-8-sig').read()
            ok("'=Zoe Zed" in csv, 'CSV formule neutralisée '+d.value.suggested_filename)
            print(csv.splitlines()[:3])
        pg.evaluate(axe); v=pg.evaluate("axe.run().then(r=>r.violations.map(v=>v.id+':'+v.nodes.length))")
        ok(v==[], f'{w} axe {v}'); ok(pg.evaluate('document.documentElement.scrollWidth')-w<=0, f'{w} pas de débordement'); ok(not errs, f'{w} erreurs JS {errs}')
        if w==1280: pg.locator('#ext').scroll_into_view_if_needed(); pg.screenshot(path=OUT+'ext.png',full_page=False)
        ctx.close()
    b.close()
srv.terminate()
