# Publications à examiner, « Toutes les sources » : HAL, OpenAlex et IdRef réunis en une seule liste (tout est simulé)
from commun import *
import subprocess,time,json,re
from playwright.sync_api import sync_playwright
U='http://localhost:8828'
srv=subprocess.Popen(['python3','-m','http.server','8828','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
STUB=open(ICI+'/admin_hal.py').read().split('STUB="""')[1].split('"""')[0]
res=[]
def ok(c,m,i=''): res.append((m,bool(c))); print(('OK  ' if c else 'FAIL'),m,'' if c else i)
C='https://shs.cairn.info/'
def d(ref,i,cit,url): return {'citation':cit,'referentiel':ref,'id':i,'URI':url+'/id','URL':url}
IR={'sudoc':{'result':{'role':[{'unimarcCode':'070','roleName':'Auteur','doc':[
  d('hal','hal-07777777','Signalée par IdRef. A P, 2025','https://hal.science/hal-07777777'),
  d('cairn','2025','PASSANT Adrien. « Un article trouvé dans trois bases différentes ». Revue inventée, 2025, p. 5 - 40.',C+'revue-inventee-2025-3-page-5?lang=fr'),
  d('cairn','9782000000001','PASSANT Adrien, « Chapitre 2. Un chapitre que seul Cairn connaît », dans : AUTRE Ana. Le livre inventé. Caen, Test, Essais, 2025, p. 1 - 9.',C+'livre--9782000000001-page-1?lang=fr'),
  d('slsp','1','Catalogue étranger /2025','https://exemple.ch/1')]},{'unimarcCode':'555','roleName':'Membre du jury','doc':d('sudoc','5','Jury / A B / Paris : Test , 2025','https://www.sudoc.fr/5')}]}}}
A={'title':'Un article trouvé dans trois bases différentes','year':2025,'type':'ART','authors':['A P'],'venue':'Revue inventée'}
S={'idref':'ok','ids':'ok','ign':{}}; calls=[]; times=[]; posts=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    def page(w=1280):
        calls.clear(); times.clear(); pg=b.new_context(viewport={'width':w,'height':900}).new_page(); pg.errs=[]; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
        def route(r):
            u=r.request.url
            if 'identity.netlify.com' in u: return r.fulfill(body=STUB,content_type='application/javascript')
            if 'www.idref.fr/services' in u:
                times.append(time.time()); calls.append(u)
                if S['idref']=='ko': return r.abort()
                return r.fulfill(json=IR if len(times)==1 or S['idref']=='same' else {'sudoc':{'result':{'name':'x'}}},headers={'Access-Control-Allow-Origin':'*'})
            if not u.startswith(U): return r.abort()
            if 'functions' in u: calls.append(u)
            if 'admin-items' in u: return r.fulfill(json={'items':[]})
            if 'admin-hal-ignored' in u:
                if r.request.method=='POST':
                    x=json.loads(r.request.post_data); posts.append(x); S['ign'].pop(x['halId'],None) if x['action']=='restore' else S['ign'].update({x['halId']:{'at':'2026-12-28','by':'x'}}); return r.fulfill(json={'ok':True})
                return r.fulfill(json={'ignored':S['ign']})
            if 'admin-hal-author?ids=' in u:
                if S['ids']=='ko': return r.fulfill(status=502,json={'message':'x'})
                return r.fulfill(json={'docs':[dict(A,halId='hal-07777777',uri='https://hal.science/hal-07777777',doi='',title='Une communication que seul IdRef signale',type='COMM',inColl=False)]})
            if 'admin-hal-author' in u: return r.fulfill(json={'docs':[dict(A,halId='hal-01111111',uri='https://hal.science/hal-01111111',doi='',inColl=True)] if sum('admin-hal-author' in c for c in calls)==1 else []})
            if 'admin-openalex-author' in u: return r.fulfill(json={'docs':[dict(A,key='doi:10.1234/abc',doi='10.1234/abc',year=2026)] if sum('openalex' in c for c in calls)==1 else []})
            if 'hal-check' in u: return r.fulfill(json={'matches':{}})
            return r.continue_()
        pg.route('**/*',route); pg.goto(U+'/admin-hal.html'); pg.wait_for_selector('#run'); pg.wait_for_timeout(300); return pg
    def run(pg,who=None):
        if who: pg.select_option('#whoSel',who)
        pg.click('#run'); pg.wait_for_function("!document.getElementById('run').disabled",timeout=90000)
    pg=page(); ok(pg.input_value('#src')=='all' and not calls,'« Toutes les sources » par défaut, aucun appel avant le clic')
    ok(pg.locator('#whoSel option').count()==29,'les 28 chercheurs peuvent être analysés',pg.locator('#whoSel option').count())
    run(pg,'Adrien Passant'); t=pg.inner_text('#rows'); ok(pg.locator('#rows tr').count()==3,'cinq références → trois publications',t)
    row=pg.locator('#rows tr',has_text='trois bases'); x=row.inner_text(); ok(all(k in x for k in ('Voir dans HAL','Voir la publication (DOI)','Voir dans Cairn','10.1234/abc')),'une ligne, avec ses trois sources',x)
    ok(row.locator('a.btnlink').get_attribute('href')=='/import.html?hal=hal-01111111','pré-remplissage depuis HAL')
    ok('Une communication que seul IdRef signale' in t and 'Un chapitre que seul Cairn connaît' in t and 'Jury' not in t and 'étranger' not in t,'publications connues d’IdRef seulement',t)
    ok('1 référence(s) d’IdRef laissée(s) de côté' in pg.inner_text('#progress'),'références laissées de côté annoncées',pg.inner_text('#progress'))
    c=pg.locator('#rows tr',has_text='seul Cairn'); c.locator('[data-act=ignore]').click(); pg.wait_for_timeout(300); ok(re.match(r'^ir:[a-z0-9]{4,16}$',posts[-1]['halId']) and pg.inner_text('#sIgn')=='1','écarter une publication IdRef',posts[-1])
    pg.select_option('#view','ignored'); pg.click('[data-act=restore]'); pg.wait_for_timeout(300); ok(posts[-1]['action']=='restore' and pg.inner_text('#sIgn')=='0','rétablir'); pg.select_option('#view','todo')
    S['ign']={'doi:10.1234/abc':{'at':'2026-12-01'}}; calls.clear(); times.clear(); run(pg); ok(pg.inner_text('#sIgn')=='1' and 'trois bases' not in pg.inner_text('#rows'),'écartée sous une autre source : reste écartée'); S['ign']={}
    pg.add_script_tag(content=AXE); v=pg.evaluate("axe.run(document,{runOnly:['wcag2a','wcag2aa']})")['violations']; ok(not v,'axe : aucune anomalie',[k['id'] for k in v]); ok(not pg.errs,'aucune erreur JS',pg.errs); pg.close()
    pg=page(); run(pg); g=[b-a for a,b in zip(times,times[1:])]; ok(len(times)==27 and min(g)>=1,'IdRef : 27 chercheurs, un appel par seconde au plus',(len(times),min(g) if g else 0)); pg.close()
    S['ids']='ko'; pg=page(); run(pg,'Adrien Passant'); ok('HAL n’a pas répondu pour 1 notice' in pg.inner_text('#progress') and pg.locator('#rows tr').count()==2,'HAL muet pour les notices d’IdRef : dit, le reste est montré',pg.inner_text('#progress')); pg.close(); S['ids']='ok'
    S['idref']='ko'; pg=page(); run(pg,'Adrien Passant'); ok('Adrien Passant (IdRef)' in pg.inner_text('#progress') and len(times)==2 and pg.locator('#rows tr').count()==1,'IdRef en panne : un nouvel essai, puis signalé ; HAL et OpenAlex restent',pg.inner_text('#progress')); pg.close(); S['idref']='ok'
    pg=page(); pg.select_option('#src','ir'); run(pg,'Karim Saïd'); ok(pg.locator('#rows tr').count()==3 and not any('openalex' in c for c in calls),'IdRef seul : chercheur sans ORCID ni idHAL'); pg.close()
    for w in (375,320):
        pg=page(w); run(pg,'Adrien Passant'); ok(pg.evaluate('document.documentElement.scrollWidth<=innerWidth+1&&[...document.querySelectorAll("#rows a,#rows button")].every(e=>e.getBoundingClientRect().right<=innerWidth)'),'%d px : rien ne sort de l’écran'%w); pg.close()
srv.terminate(); print('ECHECS:',[m for m,c in res if not c])
