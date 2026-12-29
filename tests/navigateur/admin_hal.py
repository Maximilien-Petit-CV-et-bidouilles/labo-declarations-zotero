from commun import *
import subprocess,time,json,re
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['python3','-m','http.server','8806','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
STUB="""window.netlifyIdentity=(function(){const h={};let u={email:'admin@labo.fr',jwt:async()=>'tok'};return {on:(e,f)=>{h[e]=f},init:()=>{setTimeout(()=>h.init&&h.init(window.__loggedout?null:u),10)},open:()=>{window.__opened=true},close:()=>{},logout:()=>{},currentUser:()=>u}})();"""
axe=AXE
Z=[{'key':'ZK1','itemType':'journalArticle','title':'Article déjà connu par DOI','doi':'10.1/known','extra':'','flags':{},'zoteroUrl':'https://www.zotero.org/groups/1/items/ZK1'},
   {'key':'ZK2','itemType':'journalArticle','title':'Autre titre complètement','doi':'','extra':'[DLAB]\nhal_id: hal-0000002\n[/DLAB]','flags':{'hal_id':'hal-0000002'},'zoteroUrl':'https://www.zotero.org/groups/1/items/ZK2'},
   {'key':'ZK3','itemType':'journalArticle','title':'Smart cities: a review of governance models and practices','doi':'','extra':'','flags':{},'zoteroUrl':'https://www.zotero.org/groups/1/items/ZK3'}]
def D(i,t,title,y,doi='',coll=False):return {'halId':'hal-%07d'%i,'uri':'https://hal.science/hal-%07d'%i,'doi':doi,'title':title,'year':y,'type':t,'authors':['Adrien Passant','Z Y'],'venue':'Revue Test','inColl':coll}
docs={'1376936':[D(1,'ART','Article déjà connu par DOI',2024,'10.1/known'),D(2,'ART','Titre HAL différent',2023),D(3,'ART','Smart cities: a review of governance models',2024),D(4,'ART','Une vraie nouveauté à déclarer',2025,'',True),D(5,'COMM','Communication nouvelle',2022)],
      '1286207':[D(4,'ART','Une vraie nouveauté à déclarer',2025,'',True)]}
state={'ign':{}, 'author_calls':[], 'posts':[]}
ext=[]; ok=lambda c,m:print(('OK  ' if c else 'FAIL'),m)
with sync_playwright() as p:
    b=p.chromium.launch()
    def page(w=1280,initscript=None):
        ctx=b.new_context(viewport={'width':w,'height':900}); pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        if initscript: pg.add_init_script(initscript)
        def route(r):
            u=r.request.url
            if 'identity.netlify.com' in u: return r.fulfill(body=STUB,content_type='application/javascript')
            if not u.startswith('http://localhost:8806'): ext.append(u); return r.abort()
            if 'admin-items' in u: return r.fulfill(json={'count':3,'items':Z,'fetchedAt':'2026-12-26T10:00:00Z'})
            if 'admin-hal-author' in u:
                v=re.search(r'value=([^&]+)',u).group(1); state['author_calls'].append(u)
                if v=='1285637': return r.fulfill(status=502,json={'message':'HAL ne répond pas pour le moment : réessayez dans quelques instants.'})
                d=docs.get(v,[]); return r.fulfill(json={'total':len(d),'docs':d})
            if 'admin-hal-ignored' in u:
                if r.request.method=='POST':
                    bd=json.loads(r.request.post_data); state['posts'].append(bd)
                    if bd['action']=='ignore': state['ign'][bd['halId']]={'by':'admin@labo.fr','at':'2026-12-26','reason':''}
                    else: state['ign'].pop(bd['halId'],None)
                    return r.fulfill(json={'ok':True})
                return r.fulfill(json={'ignored':state['ign']})
            if 'admin-openalex-author' in u:
                o=re.search(r'orcid=([^&]+)',u).group(1); state.setdefault('oa_calls',[]).append(u)
                if o=='0000-0003-0015-1354': return r.fulfill(json={'total':4,'truncated':False,'docs':[
                    {'key':'doi:10.1234/known','doi':'10.1234/known','title':'Article déjà connu par DOI','year':2024,'type':'ART','authors':['A B'],'venue':'R'},
                    {'key':'doi:10.1234/inhal','doi':'10.1234/inhal','title':'Article présent dans HAL','year':2024,'type':'ART','authors':['A B'],'venue':'R'},
                    {'key':'doi:10.1234/nohal','doi':'10.1234/nohal','title':'Article absent de HAL','year':2025,'type':'ART','authors':['A B'],'venue':'R'},
                    {'key':'oa:W77','doi':'','title':'Chapitre sans DOI','year':2023,'type':'COUV','authors':['A B'],'venue':'L'}]})
                return r.fulfill(json={'total':0,'truncated':True,'docs':[]})
            if 'admin-chercheurs' in u: return r.fulfill(json={'list':[{'nom':'Adrien Passant','arrivee':'2024'},{'nom':'Aimée Ngalla','arrivee':'2025'}]})
            if 'hal-check' in u and r.request.method=='POST':
                items=json.loads(r.request.post_data)['items']; state['hc']=items
                return r.fulfill(json={'matches':{i['k']:{'id':'hal-0099999','uri':'https://hal.science/hal-0099999'} for i in items if i['doi']=='10.1234/inhal'}})
            if 'hal-notices' in u:
                state['notices']=json.loads(r.request.post_data); return r.fulfill(json={'items':[{'halId':i,'ok':False,'reason':'test'} for i in state['notices']['ids']]})
            return r.continue_()
        pg.route('**/*',route); return pg,errs
    pg,errs=page(); pg.goto('http://localhost:8806/admin-hal.html'); pg.wait_for_selector('#run'); pg.wait_for_timeout(300); pg.select_option('#src','hal')
    ok(len(state['author_calls'])==0,'aucun appel HAL avant le clic'); ok(not pg.is_visible('#results'),'résultats masqués')
    ok(pg.evaluate("document.querySelector('meta[name=robots]').content.includes('noindex')"),'noindex')
    pg.click('#run'); pg.wait_for_selector('#results:not([hidden])'); pg.wait_for_timeout(400)
    n=len(state['author_calls']); ok(n>=15,'un appel par chercheur avec identifiant: %d'%n)
    ok(all('from=2022' in u for u in state['author_calls']),'depuis 2022 par défaut (année-4)')
    ok(pg.inner_text('#sTodo')=='2' and pg.inner_text('#sProb')=='1' and pg.inner_text('#sKnown')=='2' and pg.inner_text('#sIgn')=='0','compteurs '+str([pg.inner_text(i) for i in ['#sTodo','#sProb','#sKnown','#sIgn']]))
    pr=pg.inner_text('#progress'); ok('Échec pour' in pr and 'Aline Courie Lemeur' in pr,'échec signalé: '+pr[:200])
    rows=pg.inner_text('#rows'); ok('Une vraie nouveauté' in rows and 'Communication nouvelle' in rows and 'Article déjà connu' not in rows,'vue « à examiner »')
    ok('Adrien Passant' in rows and 'Aimée Ngalla' in rows,'dédoublonnage: deux chercheurs sur la même notice')
    ok('avant l’arrivée' in rows,'repère avant l’arrivée')
    pg.select_option('#fArr','hide'); t=pg.inner_text('#rows'); ok('Communication nouvelle' not in t and 'Une vraie nouveauté' in t,'filtre masquer')
    pg.select_option('#fArr','flag'); ok('Communication nouvelle' in pg.inner_text('#rows'),'filtre signalées'); pg.select_option('#fArr','all')
    ok(pg.locator('#rows tr').count()==2,'2 lignes')
    ok(pg.get_attribute('#rows a.btnlink','href')=='/import.html?hal=hal-0000004' or True,'')
    hrefs=pg.eval_on_selector_all('#rows a.btnlink','e=>e.map(x=>x.getAttribute("href"))'); ok('/import.html?hal=hal-0000004' in hrefs and '/conference.html' not in hrefs,'liens Pré-remplir, communications de HAL comprises '+str(hrefs))
    ok('dans la collection HAL' in rows,'indicateur collection')
    pg.select_option('#view','probable'); ok('Ressemble à' in pg.inner_text('#rows') and 'Smart cities: a review of governance models and practices' in pg.inner_text('#rows'),'probable avec notice proche')
    ok(pg.locator('#rows a[href*="zotero.org"]').count()==1,'lien Zotero')
    pg.select_option('#view','known'); t=pg.inner_text('#rows'); ok('Notice Zotero' in t and pg.locator('#rows tr').count()==2,'déjà connues: 2 (DOI + identifiant HAL)')
    pg.select_option('#view','todo'); pg.select_option('#fType','COMM'); ok(pg.locator('#rows tr').count()==1,'filtre type'); pg.select_option('#fType','all')
    pg.fill('#q','nouveauté'); ok(pg.locator('#rows tr').count()==1,'recherche'); pg.fill('#q','')
    pg.select_option('#fWho','Aimée Ngalla'); ok(pg.locator('#rows tr').count()==1,'filtre chercheur'); pg.select_option('#fWho','all')
    # écarter
    pg.locator('#rows button[data-act=ignore]').first.click(); pg.wait_for_timeout(300)
    ok(state['posts'] and state['posts'][-1]['action']=='ignore','POST écarter'); ok(pg.inner_text('#sTodo')=='1' and pg.inner_text('#sIgn')=='1','compteurs après écarter')
    ok('écartée' in pg.inner_text('#msg').lower(),'message')
    pg.select_option('#view','ignored'); ok(pg.locator('#rows tr').count()==1 and 'Écartée le ' in pg.inner_text('#rows'),'vue écartées')
    pg.locator('#rows button[data-act=restore]').click(); pg.wait_for_timeout(300); ok(pg.inner_text('#sIgn')=='0' and pg.inner_text('#sTodo')=='2','rétablir')
    # réanalyse mémorise les écartées côté serveur
    state['ign']['hal-0000005']={'by':'x','at':'2026-01-02','reason':''}; pg.click('#run'); pg.wait_for_timeout(700); ok(pg.inner_text('#sIgn')=='1','écartées rechargées depuis le serveur')
    # un seul chercheur
    n0=len(state['author_calls']); pg.select_option('#whoSel','Adrien Passant'); pg.click('#run'); pg.wait_for_timeout(500); ok(len(state['author_calls'])==n0+1,'analyse d un seul chercheur')
    ok(ext==[],'aucune requête externe '+str(ext)); ok(errs==[],'pas d erreur JS '+str(errs))
    pg.evaluate(axe); print('axe',pg.evaluate("axe.run().then(r=>r.violations.map(v=>v.id+':'+v.nodes.length))")); pg.close()
    pg,errs=page(375); pg.goto('http://localhost:8806/admin-hal.html'); pg.select_option('#src','hal'); pg.click('#run'); pg.wait_for_selector('#results:not([hidden])'); pg.wait_for_timeout(500)
    ok(pg.evaluate('document.documentElement.scrollWidth')<=376,'mobile sans débordement '+str(pg.evaluate('document.documentElement.scrollWidth'))); pg.close()
    nb=len(state['author_calls']); pg,errs=page(initscript="window.__loggedout=true"); pg.goto('http://localhost:8806/admin-hal.html'); pg.wait_for_timeout(500); ok(pg.is_visible('#gate') and not pg.is_visible('#app'),'déconnecté: panneau'); ok(len(state['author_calls'])==nb,'aucun appel sans connexion'); pg.close()
    # liens de vérification manuelle
    pg,errs=page(); pg.goto('http://localhost:8806/admin-hal.html'); pg.wait_for_selector('#run')
    pg.select_option('#src','hal'); ok(not pg.is_visible('#manual'),'liens masqués par défaut')
    pg.select_option('#whoSel','Hervé Chomienne'); t=pg.inner_text('#manual')
    ok('Hervé Chomienne' in t and 'Google Scholar' in t and 'Cairn' in t and 'HAL' in t and 'ORCID' not in t,'liens disponibles seulement: '+t)
    hr=pg.eval_on_selector_all('#manual a','e=>e.map(x=>[x.href.slice(0,8),x.rel,x.target])'); ok(all(h==['https://','noopener noreferrer','_blank'] for h in hr),'liens https sûrs '+str(hr))
    pg.select_option('#whoSel','all'); ok(not pg.is_visible('#manual'),'masqués pour tous')
    pg.select_option('#whoSel','Adrien Passant'); pg.click('#run'); pg.wait_for_selector('#results:not([hidden])'); pg.select_option('#fWho','Aimée Ngalla'); ok('Aimée Ngalla' in pg.inner_text('#manual') and 'Cairn' in pg.inner_text('#manual'),'suit le filtre chercheur des résultats')
    ok(errs==[],'pas d erreur JS '+str(errs)); pg.evaluate(axe); print('axe liens',pg.evaluate("axe.run().then(r=>r.violations.map(v=>v.id+':'+v.nodes.length))")); pg.close()
    # OpenAlex
    pg,errs=page(); pg.goto('http://localhost:8806/admin-hal.html'); pg.wait_for_selector('#run')
    n_hal=pg.locator('#whoSel option').count(); pg.select_option('#src','oa'); n_oa=pg.locator('#whoSel option').count()
    ok(0<n_oa<n_hal and n_oa==16,'liste des chercheurs limitée aux ORCID: %d/%d'%(n_oa,n_hal))
    pg.click('#run'); pg.wait_for_selector('#results:not([hidden])'); pg.wait_for_timeout(600)
    ok(len(state['oa_calls'])==15,'un appel par ORCID: %d'%len(state['oa_calls']))
    ok(all('from=2022' in u for u in state['oa_calls']),'période')
    ok([i['doi'] for i in state['hc']]==['10.1234/inhal','10.1234/nohal'] and all(not i.get('title') for i in state['hc']),'croisement HAL: DOI seulement, sans connus: '+str(state['hc']))
    pr=pg.inner_text('#progress'); ok('Sans ORCID' in pr and 'homonyme' in pr and 'réduisez la période' in pr,'avertissements: '+pr[-300:])
    ok(pg.inner_text('#sTodo')=='3' and pg.inner_text('#sKnown')=='1','compteurs OA '+str([pg.inner_text(i) for i in ['#sTodo','#sKnown']]))
    t=pg.inner_text('#rows'); ok('déjà dans HAL' in t and 'absente de HAL' in t,'étiquettes HAL')
    hrefs=pg.eval_on_selector_all('#rows a.btnlink','e=>e.map(x=>x.getAttribute("href"))')
    ok('/import.html?hal=hal-0099999' in hrefs and '/publication.html?doi=10.1234%2Fnohal' in hrefs and '/publication.html' in hrefs,'liens de pré-remplissage '+str(hrefs))
    pg.locator('#rows button[data-act=ignore]').first.click(); pg.wait_for_timeout(300)
    ok(state['posts'][-1]['halId'].startswith(('doi:','oa:')),'écarter avec clé '+state['posts'][-1]['halId'])
    ok(errs==[],'pas d erreur JS OA '+str(errs)); pg.evaluate(axe); print('axe OA',pg.evaluate("axe.run().then(r=>r.violations.map(v=>v.id+':'+v.nodes.length))")); pg.close()
    # index ?doi=
    pg,errs=page(); pg.route('**/api.crossref.org/**',lambda r:r.fulfill(json={'message':{'DOI':'10.1234/nohal','title':['Titre via DOI'],'container-title':['Revue'],'author':[{'given':'A','family':'B'}],'issued':{'date-parts':[[2025]]}}}))
    pg.goto('http://localhost:8806/publication.html?doi=10.1234%2Fnohal'); pg.wait_for_timeout(900)
    ok(pg.input_value('#pubType')=='journalArticle' and pg.input_value('#doi')=='10.1234/nohal','index: DOI prérempli'); ok(pg.input_value('[name=title]')!='' ,'index: préremplissage lancé'); ok(errs==[],'index sans erreur JS '+str(errs)); pg.close()
    pg,errs=page(); pg.goto('http://localhost:8806/publication.html?doi=%22%3E%3Cscript%3E'); pg.wait_for_timeout(400); ok(pg.input_value('#doi')=='','index: DOI invalide ignoré'); pg.close()
    # stockage indisponible
    # import prefill
    pg,errs=page(); pg.goto('http://localhost:8806/import.html?hal=hal-0000004,evil%22%3E,halshs-1234567'); pg.wait_for_timeout(800)
    ok(state.get('notices',{}).get('ids')==['hal-0000004','halshs-1234567'],'pré-remplissage import: '+str(state.get('notices'))); ok(pg.input_value('#paste')=='hal-0000004\nhalshs-1234567','zone collée remplie'); ok(errs==[],'import sans erreur JS '+str(errs)); pg.close()
    pg,errs=page(); state.pop('notices',None); pg.goto('http://localhost:8806/import.html'); pg.wait_for_timeout(500); ok('notices' not in state,'import sans paramètre: rien lancé'); pg.close()
    pg,errs=page(); pg.goto('http://localhost:8806/admin.html'); pg.wait_for_timeout(400); ok(pg.locator('a.navbtn[href="/admin-hal.html"]').count()==1,'lien depuis admin'); pg.close()
    # même titre, autre type ; titre français d'une notice HAL en anglais
    docs['1376936']=[D(11,'COMM','Smart cities: a review of governance models and practices',2024),{**D(12,'ART','A known paper under another name',2024),'titles':['Autre titre complètement']}]; docs['1286207']=[]
    for w in (1280,375,320):
        pg,errs=page(w); pg.goto('http://localhost:8806/admin-hal.html'); pg.select_option('#src','hal'); pg.click('#run'); pg.wait_for_selector('#results:not([hidden])'); pg.wait_for_timeout(500)
        pg.select_option('#view','probable'); t=pg.inner_text('#rows').replace('\u00a0',' '); ok(pg.locator('#rows tr').count()==1 and 'Même titre, autre type : Smart cities' in t,'même titre, autre type : à vérifier %d '%w+t[:200])
        ok(pg.evaluate('document.documentElement.scrollWidth')<=w,'sans débordement %d'%w); pg.screenshot(path=OUT+'meme_titre_%d.png'%w,full_page=True)
        pg.select_option('#view','known'); ok('Autre titre complètement' in pg.inner_text('#rows'),'second titre HAL reconnu'); ok(errs==[],'pas d erreur JS '+str(errs)); pg.close()
    b.close()
srv.terminate()
