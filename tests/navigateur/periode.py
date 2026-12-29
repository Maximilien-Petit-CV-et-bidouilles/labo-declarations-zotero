# Deux périodes : Suivi (compteurs, filtre, X2HAL), Contrôle, fiche chercheur, collecte des archives par lots, 1 500 notices (tout est simulé)
from commun import *
import subprocess,time,json,re
from playwright.sync_api import sync_playwright
U='http://localhost:8874'; srv=subprocess.Popen(['python3','-m','http.server','8874','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1); res=[]
STUB=open(ICI+'/admin_hal.py',encoding='utf-8').read().split('STUB="""')[1].split('"""')[0]
def ok(c,m,i=''): res.append(bool(c)); print('OK  ' if c else 'FAIL',m,'' if c else i)
sp=lambda t:t.replace('\u00a0',' ')
LETTERS='abcdefghijklmnopqrstuvwxyz'
def W(i): return ' '.join(''.join(LETTERS[(i*k+j*7)%26] for j in range(6)) for k in (3,5,11))+' %d'%i
def it(i,d): return {'key':'K%05d'%i,'itemType':'journalArticle','title':'Étude '+W(i),'date':d,'creators':[{'creatorType':'author','firstName':'Adrien','lastName':'Passant'}],'publicationTitle':'Revue inventée','flags':{},'tex':{},'tags':[],'zoteroUrl':'https://www.zotero.org/users/1/items/K%05d'%i}
FEW=[it(1,'2024'),it(2,'2025-03'),it(3,'2026'),it(4,''),it(5,'2023-12-31'),it(6,'2015')]
BIG=[it(i,str(1998+i%29)) for i in range(1500)]
N=230; asks=[]
def h(i,t,y,coll): return {'halId':i,'uri':'https://hal.science/'+i,'doi':'','title':t,'year':y,'type':'ART','authors':['Adrien Passant'],'venue':'Revue inventée','inColl':coll}
OLD=[h('hal-04%06d'%i,'Archive '+W(i+50),2000+i%24,True) for i in range(N)]+[h('hal-05000001','Travail fait ailleurs avant le laboratoire',2010,False),h('hal-05000002','Une date changée entre-temps',2024,True)]
try:
  with sync_playwright() as p:
    b=p.chromium.launch(); S={'items':FEW}
    def page(path,w=1280):
        cx=b.new_context(viewport={'width':w,'height':900}); cx.add_init_script('window.CROSSREF_GAP=0'); errs=[]; cx.on('page',lambda g:g.on('pageerror',lambda e:errs.append(str(e))))
        def route(r):
            u=r.request.url
            if 'identity.netlify.com' in u: return r.fulfill(body=STUB,content_type='application/javascript')
            if not u.startswith(U): return r.abort()
            if 'public-suivi' in u or 'admin-items' in u: return r.fulfill(json={'items':S['items']})
            if 'admin-hal-ignored' in u: return r.fulfill(json={'ignored':{}})
            if 'admin-hal-author' in u: asks.append(u); return r.fulfill(json={'docs':OLD if 'to=2023' in u else []})
            if 'admin-openalex-author' in u: asks.append(u); return r.fulfill(json={'docs':[]})
            if 'hal-notices' in u: return r.fulfill(json={'items':[{'halId':x,'ok':True,'item':{'pubType':'journalArticle','title':next(d['title'] for d in OLD if d['halId']==x),'authors':[{'firstName':'Adrien','lastName':'Passant'}],'date':'2010','publication':'Revue inventée','doi':'','halId':x,'language':'fr','tags':[]}} for x in json.loads(r.request.post_data)['ids']]})
            if 'hal-check' in u: return r.fulfill(json={'docs':[],'matches':{}})
            if '.netlify/functions' in u: return r.fulfill(json={})
            return r.continue_()
        cx.route('**/*',route); pg=cx.new_page(); pg.goto(U+path); return cx,pg,errs
    ax=lambda g:(g.evaluate(AXE),g.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+" "+v.nodes[0].target))'))[1]
    for w in (1280,375,320):
        cx,pg,errs=page('/suivi.html',w); pg.wait_for_function("document.getElementById('hTodo').textContent==='4'",timeout=15000); T=lambda i:pg.inner_text(i)
        ok(T('#sTotal')=='6' and T('#hAbs')=='2' and pg.input_value('#filterYear')=='all',f'{w} Suivi : tout est fusionné, 4 à déposer, 2 absentes d’avant 2024',(T('#sTotal'),T('#hAbs')))
        pg.wait_for_timeout(1200)      # fin du fondu d’ouverture
        v=ax(pg); ok(v==[],f'{w} axe Suivi',v); ok(pg.evaluate('document.documentElement.scrollWidth<=innerWidth'),f'{w} Suivi ne déborde pas'); pg.locator('.hal-stats').screenshot(path=OUT+f'periode_suivi{w}.png')
        pg.evaluate("document.getElementById('controls').classList.remove('collapsed')")
        pg.select_option('#filterYear','eval'); ok(T('#sTotal')=='4' and pg.is_hidden('[data-hal=abs]'),f'{w} évaluation : 4, dont la notice sans date')
        pg.select_option('#filterYear','arch'); ok(T('#sTotal')=='2' and T('#hTodo')=='0' and 'Absente de HAL' in T('#rows'),f'{w} archives : 2, rien à déposer')
        pg.select_option('#filterYear','2023'); ok(T('#sTotal')=='1',f'{w} une année'); pg.click('#reset'); ok(T('#sTotal')=='6',f'{w} réinitialiser'); ok(errs==[],f'{w} JS Suivi',errs); cx.close()
        cx,pg,errs=page('/controle.html',w); pg.wait_for_selector('#cards button'); pg.wait_for_timeout(500); n=lambda:int(pg.locator('#cards button b').first.inner_text())
        ok(pg.input_value('#yr')=='eval' and n()==4,f'{w} Contrôle : s’ouvre sur l’évaluation',n()); pg.select_option('#yr','arch'); pg.wait_for_timeout(100); t=pg.inner_text('#list'); ok(n()==2 and '2 publication(s) sans aucune anomalie sur 2' in t and 'Avant 2024, seuls' in t,f'{w} archives : allégé',t[:300])
        pg.select_option('#yr',''); pg.wait_for_timeout(100); ok(n()==6,f'{w} tout'); v=ax(pg); ok(v==[],f'{w} axe Contrôle',v); ok(errs==[],f'{w} JS Contrôle',errs); cx.close()
    # collecte
    S['items']=[]; asks.clear(); cx,pg,errs=page('/admin-hal.html'); pg.wait_for_selector('#run'); pg.wait_for_timeout(300)
    pg.select_option('#src','hal'); pg.select_option('#from','arch'); pg.select_option('#whoSel','Adrien Passant'); pg.click('#run'); pg.wait_for_function("!document.getElementById('run').disabled"); pr=sp(pg.inner_text('#progress'))
    ok(len(asks)==1 and 'from=1950&to=2023' in asks[0],'demande bornée à 2023',asks); ok('avant 2024' in pr and f'{N} publication(s) de la collection' in pr,'annonce',pr)
    ok(pg.inner_text('#sTodo')==str(N+1),'publication de 2024 écartée',pg.inner_text('#sTodo')); pg.fill('#q','ailleurs'); pg.wait_for_timeout(300); ok(not pg.is_checked('#rows [data-pick]'),'hors collection : non cochée d’avance'); pg.fill('#q',''); pg.wait_for_timeout(300)
    ok('200 premières' in pg.inner_text('#bulkImport'),'lots de 200',pg.inner_text('#bulkImport')); v=ax(pg); ok(v==[],'axe collecte',v); pg.screenshot(path=OUT+'periode_collecte.png')
    with cx.expect_page() as x: pg.click('#bulkImport')
    im=x.value; ok('30 cochée(s)' in sp(pg.inner_text('#msg')),'reste annoncé',pg.inner_text('#msg')); im.wait_for_function("document.querySelectorAll('#rows tr').length===200 && !document.getElementById('analyse').disabled",timeout=60000); ok(True,'200 notices reçues par la page Import')
    ok(f'({N-200})' in pg.inner_text('#bulkImport'),'le reste est prêt pour l’envoi suivant',pg.inner_text('#bulkImport')); ok(errs==[],'JS collecte',errs); cx.close()
    # le même bouton, période récente : rien n'est coché d'avance
    asks.clear(); cx,pg,errs=page('/admin-hal.html'); pg.wait_for_selector('#run'); pg.wait_for_timeout(300); pg.select_option('#src','hal'); pg.select_option('#from','2024'); pg.select_option('#whoSel','Adrien Passant'); pg.click('#run'); pg.wait_for_function("!document.getElementById('run').disabled")
    ok('to=' not in asks[0].split('from=')[1] and pg.locator('[data-pick]:checked').count()==0,'depuis 2024 : comme avant',asks); cx.close()
    # grande base
    S['items']=BIG
    for path,js in (('/suivi.html',"document.getElementById('sTotal').textContent==='1500'"),('/controle.html',"document.querySelectorAll('#cards button').length>0")):
        t=time.time(); cx,pg,errs=page(path); pg.wait_for_function(js,timeout=30000); d=time.time()-t; ok(d<6 and errs==[],f'1 500 notices, {path} : {d:.1f} s',errs)
        sel='#filterYear' if 'suivi' in path else '#yr'; t=time.time(); pg.select_option(sel,'arch'); d=time.time()-t; ok(d<2,f'   changement de période : {d:.2f} s'); cx.close()
    b.close()
finally: srv.terminate()
print('TOTAL',sum(res),'/',len(res))
