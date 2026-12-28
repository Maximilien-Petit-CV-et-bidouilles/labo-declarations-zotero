# Publications à examiner : test de la liaison avec IdRef (serveur, puis navigateur), avec des réponses simulées
from commun import *
import subprocess,time,json
from playwright.sync_api import sync_playwright
U='http://localhost:8827'
srv=subprocess.Popen(['python3','-m','http.server','8827','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
STUB=open(ICI+'/admin_hal.py').read().split('STUB="""')[1].split('"""')[0]
ok=lambda c,m,i='':print(('OK  ' if c else 'FAIL'),m,'' if c else i)
D={'citation':'Un article <b>inventé</b>. 2025','referentiel':'cairn','id':'1','URI':'https://exemple.fr/1/id','URL':'https://exemple.fr/1'}
REP={'sudoc':{'result':{'role':{'unimarcCode':'070','marc21Code':'aut','roleName':'Auteur','count':'1','doc':D}}}}
S={'server':'ok','nav':'ok'}; calls=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    def page(w=1280):
        pg=b.new_context(viewport={'width':w,'height':900}).new_page(); pg.errs=[]; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
        def route(r):
            u=r.request.url
            if 'identity.netlify.com' in u: return r.fulfill(body=STUB,content_type='application/javascript')
            if 'www.idref.fr/services' in u:
                calls.append(u); return r.fulfill(json=REP,headers={'Access-Control-Allow-Origin':'*'}) if S['nav']=='ok' else r.abort()
            if not u.startswith(U): return r.abort()
            if 'admin-idref' in u:
                calls.append(u)
                if S['server']=='ok': return r.fulfill(json={'ms':1234,'bytes':900,'roles':[{'code':'070','name':'Auteur','n':1}],'mine':1,'recent':1,'sources':{'cairn':1},'samples':[dict(D,role='070')]})
                return r.fulfill(status=502,json={'message':'IdRef n’a pas répondu en 8 secondes.'})
            return r.continue_()
        pg.route('**/*',route); pg.goto(U+'/admin-hal.html'); pg.wait_for_selector('#run'); pg.wait_for_timeout(300); pg.click('#idrefTest summary'); return pg
    def run(pg): pg.click('#idtRun'); pg.wait_for_selector('#idtCopy:not([hidden])'); return pg.inner_text('#idtOut')
    pg=page(); ok(not calls,'aucun appel avant le clic'); ok(pg.locator('#idtWho option').count()>20,'chercheurs avec IdRef proposés')
    t=run(pg); ok(t.count('✅')==2 and '1,2' in t and 'cairn (1)' in t and '1 depuis 2024' in t,'deux voies réussies',t)
    j=json.loads(pg.input_value('#idtText')); ok(j['exemples'][0]['referentiel']=='cairn' and j['serveur']['ms']==1234,'résultat complet à copier')
    S['server']='ko'; t=run(pg); ok('❌ Par le serveur du site' in t and 'pas répondu en 8 secondes' in t and '✅ Par votre navigateur' in t and 'cairn (1)' in t,'serveur sans réponse : le navigateur prend le relais',t)
    S['nav']='ko'; t=run(pg); ok(t.count('❌')==2 and 'références à son nom' not in t,'aucune voie : dit clairement',t)
    pg.evaluate("()=>{navigator.clipboard.writeText=()=>Promise.reject(new Error('non'))}"); pg.click('#idtCopy'); ok(pg.is_visible('#idtText'),'copie refusée : texte montré')
    pg.add_script_tag(content=AXE); v=pg.evaluate("axe.run(document,{runOnly:['wcag2a','wcag2aa']})")['violations']; ok(not v,'axe : aucune anomalie',[x['id'] for x in v]); ok(not pg.errs,'aucune erreur JS',pg.errs)
    S.update(server='ok',nav='ok')
    for w in (1280,375,320):
        pg=page(w); run(pg); ok(pg.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),'%d px : pas de débordement'%w)
srv.terminate()
