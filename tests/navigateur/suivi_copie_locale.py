from commun import *
import subprocess,time
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['python3','-m','http.server','8810','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
res=[]
def chk(n,c,i=''): res.append((n,bool(c))); print(('OK  ' if c else 'FAIL'),n,(i if not c else ''))
A=lambda f,l:{'creatorType':'author','firstName':f,'lastName':l}
def W(i): return 'q'+''.join(chr(97+(i//(26**k))%26) for k in range(3))+'x'
def mk(n,pref='Publication'): return [{'key':'K%04d'%i,'itemType':['journalArticle','conferencePaper','bookSection','book'][i%4],'title':'%s de test gouvernance %s'%(pref,W(i)),'date':'%d-01-01'%(2026-i//20),'creators':[A('A','Passant')],'flags':{},'halId':'','doi':'','zoteroUrl':'','tex':{}} for i in range(n)]
V1=mk(130); V2=mk(131,'Nouvelle')
log=[]; held=[]; mode={'suivi':'ok'}
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':1280,'height':900})
    def page():
        pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        def route(r):
            u=r.request.url
            if not u.startswith('http://localhost:8810'): return r.abort()
            log.append(u.split('/')[-1])
            if 'copie=1' in u: return r.fulfill(status=500,json={})   # copie gardée par Netlify : testée dans suivi_filtres
            if 'public-suivi' in u:
                if mode['suivi']=='hold': held.append(r); return
                if mode['suivi']=='fail': return r.fulfill(status=500,json={'error':'x'})
                return r.fulfill(json={'items':mode.get('data',V1),'fetchedAt':'2026-12-26T10:00:00Z'})
            if 'hal-check' in u: return r.fulfill(json={'matches':{}} if r.request.method=='POST' else {'docs':[]})
            return r.continue_()
        pg.route('**/*',route); return pg,errs
    # 1re visite
    pg,errs=page(); pg.goto('http://localhost:8810/suivi.html'); pg.wait_for_selector('#rows td.title'); pg.wait_for_timeout(1200)
    chk('1re visite : Chart.js non chargé',not any('chart-4.4.1' in u for u in log) and pg.evaluate('typeof window.Chart')=='undefined',log)
    pg.evaluate("document.querySelector('details.fold').open=true"); pg.wait_for_timeout(900)
    chk('ouverture : Chart.js chargé une fois et graphiques dessinés',sum('chart-4.4.1' in u for u in log)==1 and pg.evaluate("typeof Chart==='function' && document.getElementById('chartYear').width>0"))
    pg.select_option('#filterType','book'); pg.wait_for_timeout(300)
    chk('graphiques suivent les filtres sans recharger',sum('chart-4.4.1' in u for u in log)==1 and not errs,errs)
    chk('copie locale enregistrée',pg.evaluate("!!localStorage.getItem('suivi.data.v1')"))
    # 2e visite : données obsolètes affichées avant la réponse
    mode['suivi']='hold'; held.clear(); log.clear(); pg.close(); pg,errs=page()
    pg.goto('http://localhost:8810/suivi.html'); pg.wait_for_selector('#rows td.title',timeout=5000)
    chk('2e visite : tableau affiché avant la réponse du serveur',pg.locator('#rows td.title').count()>0 and held,len(held))
    chk('mention « mise à jour en cours »','mise à jour en cours' in pg.inner_text('#lastUpdate'),pg.inner_text('#lastUpdate'))
    chk('pas de Chart.js sans ouverture',not any('chart-4.4.1' in u for u in log))
    pg.click('#next'); info=pg.inner_text('#pageInfo')
    mode['data']=V2; held[0].fulfill(json={'items':V2,'fetchedAt':'2026-12-26T11:00:00Z'}); pg.wait_for_timeout(800)
    chk('données à jour remplacent la copie (131) et page conservée',pg.inner_text('#pageInfo').startswith('51') and pg.inner_text('#pageInfo').endswith('/ 131') and 'Données du' not in pg.inner_text('#lastUpdate'),(info,pg.inner_text('#pageInfo'),pg.inner_text('#lastUpdate')))
    chk('copie locale mise à jour',pg.evaluate("JSON.parse(localStorage.getItem('suivi.data.v1')).items.length")==131)
    # serveur en erreur : la copie reste utilisable
    mode['suivi']='fail'; pg.close(); pg,errs=page(); pg.goto('http://localhost:8810/suivi.html'); pg.wait_for_timeout(1500)
    chk('serveur en erreur : liste conservée + message',pg.locator('#rows td.title').count()>0 and 'impossible' in pg.inner_text('#lastUpdate'),pg.inner_text('#lastUpdate'))
    # Rafraîchir : pas de copie périmée, recharge réelle
    mode['suivi']='ok'; mode['data']=V1; pg.click('#refresh'); pg.wait_for_timeout(1200)
    chk('Rafraîchir : données du serveur (130)',pg.inner_text('#pageInfo').endswith('/ 130'),pg.inner_text('#pageInfo'))
    # copie corrompue / trop ancienne
    pg.evaluate("localStorage.setItem('suivi.data.v1','{pas du json')"); pg.reload(); pg.wait_for_selector('#rows td.title'); pg.wait_for_timeout(500)
    chk('copie corrompue ignorée',pg.inner_text('#pageInfo').endswith('/ 130') and not errs,errs)
    pg.evaluate("localStorage.setItem('suivi.data.v1',JSON.stringify({saved:Date.now()-9*86400000,items:[{key:'x',title:'Vieille',itemType:'book'}]}))")
    mode['suivi']='hold'; held.clear(); pg.reload(); pg.wait_for_timeout(700)
    chk('copie de plus de 7 jours ignorée (écran de chargement)','Chargement des données' in pg.inner_text('#rows'),pg.inner_text('#rows')[:60])
    held[0].fulfill(json={'items':V1}); pg.wait_for_timeout(500)
    # mobile
    pg.set_viewport_size({'width':375,'height':800}); mode['suivi']='ok'; pg.reload(); pg.wait_for_timeout(1000)
    chk('mobile : pas de débordement',pg.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"))
    b.close()
srv.terminate(); print('ECHECS:',[n for n,o in res if not o])
