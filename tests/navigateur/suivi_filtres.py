# Suivi : compteurs et filtres, fenêtre X2HAL, changement de page, lien du titre, colonnes des demandes, copie d'attente
from commun import *
import subprocess,time
from playwright.sync_api import sync_playwright
U='http://localhost:8826'
srv=subprocess.Popen(['python3','-m','http.server','8826','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
res=[]
def chk(n,c,i=''): res.append((n,bool(c))); print(('OK  ' if c else 'FAIL'),n,(i if not c else ''))
A=[{'creatorType':'author','firstName':'A','lastName':'Passant'}]
def W(i): return 'q'+''.join(chr(97+(i//(26**k))%26) for k in range(3))+'x'
# 60 articles : 20 sur HAL (par DOI), 10 hors labo, 30 à déposer ; un sur trois sur la RSE
def mk(req=False): return [{'key':'K%04d'%i,'itemType':'journalArticle','title':('La RSE vue par ' if i%3==0 else 'Le contrôle vu par ')+W(i),'date':'%d-01-01'%(2026-i//20),'creators':A,'flags':{'hal_create':'yes'} if req and i==0 else {},
  'doi':'10.1234/d%d'%i if i<20 else '','publicationTitle':'Revue inventée','halId':'','tags':[],'zoteroUrl':'https://www.zotero.org/groups/1/items/K%04d'%i} for i in range(60)]
docs=[{'id':'hal-%d'%i,'doi':'10.1234/d%d'%i,'uri':'https://hal.science/hal-%d'%i,'title':'x','year':2026} for i in range(20)]
S={'items':mk(),'live':'ok','copy':'ok','hal':'ok'}; log=[]; held=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    def page(w=1280,go=True):
        log.clear(); held.clear(); pg=b.new_context(viewport={'width':w,'height':800}).new_page(); pg.errs=[]; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
        def route(r):
            u=r.request.url
            if not u.startswith(U): return r.abort()
            if 'functions' in u: log.append(r.request.method+' '+u.split('/')[-1])
            if 'copie=1' in u: return r.fulfill(json={'items':S['items'],'fetchedAt':'2026-12-27T10:00:00Z'}) if S['copy']=='ok' else r.fulfill(status=500,json={})
            if 'public-suivi' in u:
                if S['live']=='hold': held.append(r); return
                return r.fulfill(json={'items':S['items'],'fetchedAt':'2026-12-28T10:00:00Z'}) if S['live']=='ok' else r.fulfill(status=500,json={})
            if 'hal-check' in u:
                if r.request.method!='POST': return r.fulfill(json={'docs':docs}) if S['hal']=='ok' else r.fulfill(status=502,json={})
                ks=[x['k'] for x in r.request.post_data_json['items']]
                return r.fulfill(json={'matches':{k:{'via':'id','inColl':False,'uri':'https://hal.science/hors-'+k} for k in ks if 20<=int(k[1:])<30}})
            if 'functions' in u: return r.fulfill(json={})
            return r.continue_()
        pg.route('**/*',route); pg.goto(U+'/suivi.html')
        if go: pg.wait_for_selector('#rows td.title'); pg.wait_for_timeout(900)
        return pg
    n=lambda pg,i: pg.inner_text('#'+i).strip()
    pg=page()
    chk('compteurs HAL de départ',[n(pg,x) for x in ('hColl','hHal','hTodo')]==['20','10','30'],[n(pg,x) for x in ('hColl','hHal','hTodo')])
    chk('total affiché sous la recherche',n(pg,'found')=='60 publications',n(pg,'found'))
    chk('bulle d’aide sur chaque compteur HAL',pg.evaluate("[...document.querySelectorAll('.hstat')].every(e=>e.title.length>10)"))
    pg.select_option('#filterDdrs','yes'); pg.wait_for_timeout(200)
    chk('filtre DDRS : « 20 publications sur 60 »',n(pg,'found')=='20 publications sur 60',n(pg,'found'))
    c=int(n(pg,'hTodo')); pg.click('[data-hal=todo]'); pg.wait_for_timeout(200)
    chk('le compteur annonce ce que donne le clic',n(pg,'found')=='%d publications sur 60'%c and 0<c<30,(c,n(pg,'found')))
    chk('la rangée HAL garde ses autres nombres (on peut en changer)',int(n(pg,'hColl'))>0)
    chk('clic HAL : filtre « Demandes » intact, un seul filtre HAL',pg.input_value('#filterNeeds')=='all' and pg.input_value('#filterHal')=='todo')
    pg.click('[data-hal=todo]'); pg.click('[data-fn=NC]'); pg.wait_for_timeout(200)
    chk('clic FNEGE : filtre « Demandes » intact',pg.input_value('#filterNeeds')=='all')
    pg.fill('#q','introuvable zzz'); pg.wait_for_timeout(400)
    chk('aucun résultat annoncé, sans lien vers la liste',n(pg,'found')=='Aucune publication avec ces filtres' and pg.is_hidden('#goList'))
    pg.click('#reset'); pg.wait_for_timeout(200); chk('réinitialiser',n(pg,'found')=='60 publications')
    pg.click('#goList'); pg.wait_for_timeout(200); chk('« Voir la liste » y mène, focus compris',pg.evaluate("document.activeElement.id==='liste'&&Math.abs(document.getElementById('liste').getBoundingClientRect().top)<40"))
    pg.click('#next'); pg.wait_for_timeout(300)
    chk('page suivante : retour en haut du tableau',pg.inner_text('#pageInfo').startswith('51') and pg.evaluate("document.activeElement.id==='liste'&&document.getElementById('liste').getBoundingClientRect().top>-5"),pg.evaluate("document.getElementById('liste').getBoundingClientRect().top"))
    # titre
    hrefs=pg.evaluate("[...document.querySelectorAll('#rows td.title')].map(t=>{const a=t.querySelector(':scope > a');return a?a.href:''})")
    pg.click('#prev'); pg.wait_for_timeout(200)
    hrefs+=pg.evaluate("[...document.querySelectorAll('#rows td.title')].map(t=>{const a=t.querySelector(':scope > a');return a?a.href:''})")
    chk('titre : DOI, sinon HAL, sinon aucun lien ; jamais Zotero',sum('doi.org' in h for h in hrefs)==20 and sum('hal.science/hors-' in h for h in hrefs)==10 and hrefs.count('')==30,hrefs[:5])
    # colonnes
    vis="[...document.querySelectorAll('.req')].filter(e=>e.offsetParent!==null).length"
    chk('aucune demande : colonnes, compteurs et filtre masqués',pg.evaluate(vis)==0)
    with pg.expect_download() as d: pg.click('#csv')
    t=open(d.value.path(),encoding='utf-8-sig').read(); chk('CSV : demandes et lien Zotero toujours là','HAL demandé' in t and 'zotero.org/groups' in t)
    # X2HAL
    pg.click('#x2hal'); pg.wait_for_timeout(200); z=pg.evaluate("(()=>{const r=document.getElementById('x2dlg').getBoundingClientRect();return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)]})()")
    chk('X2HAL : fenêtre centrée',abs(z[0]-640)<12 and abs(z[1]-400)<12,z)
    box=pg.locator('#x2prob'); off=box.screenshot(); chk('X2HAL : case au style normal',box.evaluate("e=>getComputedStyle(e).appearance")=='auto')
    box.check(); pg.wait_for_timeout(100); chk('X2HAL : une case cochée se voit',box.screenshot()!=off)
    # contenu de l'export : domaine, réglages du lot, notices à corriger, affiliations
    pg.click('#x2cancel'); keep=S['items']; S['items']=[dict(x,date='2025'+x['date'][4:]) for x in keep]
    S['items'][40].update(creators=[{'creatorType':'author','firstName':'Zoé El','lastName':'Fictif'}],doi='10.1234/a_b%c',tags=['FNEGE 4','gouvernance']); S['items'][41].update(itemType='conferencePaper',conferenceName='Colloque inventé'); S['items'][42].update(creators=[{'creatorType':'author','firstName':'Adrien','lastName':'Passant'}])
    q=page(); q.click('#x2hal'); q.wait_for_timeout(200); f=q.inner_text('#x2fix').replace('\u00a0',' '); chk('X2HAL : notices à corriger','Noms d’auteurs à vérifier : 29 notices' in f and 'sans ville ni pays (obligatoire) : 1 notice' in f and 'exportée en français : 30 notices' in f,f)
    q.click('#x2fix [data-k=names] summary'); chk('X2HAL : lien vers la notice Zotero',q.get_attribute('#x2fix [data-k=names] a:has-text("%s")'%W(40),'href').endswith('/K0040') and 'nom mal coupé' in q.inner_text('#x2fix [data-k=names]'))
    q.select_option('#x2peer','yes'); q.select_option('#x2aud','international'); q.wait_for_timeout(100); chk('X2HAL : une liste ouverte le reste',q.evaluate("document.querySelector('#x2fix [data-k=names]').open"))
    q.click('#x2dlg summary:has-text("Affiliations")'); a=q.inner_text('#x2aff'); chk('X2HAL : affiliations, auteurs du laboratoire','LAREQUOI' in a and '442419' in a and 'Adrien Passant' in a and 'Fictif' not in a and 'extérieur' in a,a)
    q.screenshot(path=OUT+'x2hal.png'); q.add_script_tag(content=AXE); v=q.evaluate("axe.run('#x2dlg',{runOnly:['wcag2a','wcag2aa']})")['violations']; chk('X2HAL : axe',not v,[x['id'] for x in v])
    q.select_option('#x2split','one'); 
    with q.expect_download() as d: q.click('#x2go')
    t=open(d.value.path(),encoding='utf-8').read(); chk('X2HAL : fichier',t.count('x-domain = {shs}')==30 and 'doi = {10.1234/a_b%c}' in t and 'keywords = {gouvernance}' in t and 'FNEGE' not in t and t.count('x-audience = {International}')==30 and t.count('x-peerreviewing = {Yes}')==29,t[:600])
    chk('X2HAL : erreurs JS',not q.errs,q.errs); q.close(); S['items']=keep
    chk('erreurs JS',not pg.errs,pg.errs); pg.close()
    # avec une demande
    S['items']=mk(True); pg=page(); chk('une demande : colonnes et compteurs affichés',pg.evaluate(vis)>50 and n(pg,'sNeed')=='1',pg.evaluate(vis)); pg.close(); S['items']=mk()
    # copie d'attente
    S['live']='hold'; pg=page(go=False); pg.wait_for_selector('#rows td.title')
    chk('1re visite : copie datée affichée avant Zotero','Données du' in n(pg,'lastUpdate') and 'mise à jour en cours' in n(pg,'lastUpdate'),n(pg,'lastUpdate'))
    pg.wait_for_timeout(700); chk('HAL vérifié sans attendre Zotero',n(pg,'hColl')=='20',n(pg,'hColl'))
    gets=log.count('GET hal-check'); held[0].fulfill(json={'items':S['items'],'fetchedAt':'2026-12-28T10:00:00Z'}); pg.wait_for_timeout(500)
    chk('données identiques : à jour, sans nouvelle vérification HAL','Données à jour' in n(pg,'lastUpdate') and log.count('GET hal-check')==gets==1,(n(pg,'lastUpdate'),log)); pg.close()
    pg=page(go=False); pg.wait_for_selector('#rows td.title'); new=mk()+[dict(mk()[59],key='K0099',title='Nouvelle déclaration inventée',date='2027-01-01')]
    held[0].fulfill(json={'items':new,'fetchedAt':'2026-12-28T10:00:00Z'}); pg.wait_for_timeout(900)
    chk('nouvelle déclaration visible dès la réponse','Nouvelle déclaration' in pg.inner_text('#rows tr:first-child') and n(pg,'found')=='61 publications' and n(pg,'hTodo')=='31',(n(pg,'found'),n(pg,'hTodo'))); pg.close()
    S['live']='fail'; pg=page(); chk('Zotero en panne, 1re visite : copie conservée et signalée','impossible' in n(pg,'lastUpdate') and pg.is_hidden('#loadError'),n(pg,'lastUpdate')); pg.close()
    S['copy']='fail'; pg=page(go=False); pg.wait_for_selector('#loadError:not([hidden])'); chk('tout en panne : message et bouton',pg.is_visible('#retry') and n(pg,'found')=='Aucune donnée')
    S['live']='ok'; S['copy']='ok'; pg.click('#retry'); pg.wait_for_selector('#rows td.title'); pg.wait_for_timeout(900); chk('Réessayer : données et HAL rechargés',n(pg,'found')=='60 publications' and n(pg,'hColl')=='20'); pg.close()
    S['hal']='fail'; pg=page(); pg.wait_for_timeout(500); chk('HAL en panne : signalé','n’a pas pu être interrogé' in n(pg,'msg') and n(pg,'hErr')=='60',n(pg,'msg'))
    S['hal']='ok'; pg.click('#refresh'); pg.wait_for_timeout(1500); chk('Rafraîchir : HAL refait',n(pg,'hColl')=='20' and n(pg,'hErr')=='0',n(pg,'hColl')); pg.close()
    # mobile et accessibilité
    for w in (375,320):
        pg=page(w); chk('%d px : pas de débordement'%w,pg.evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
        pg.click('[data-hal=todo]'); pg.wait_for_timeout(200); chk('%d px : « Filtres (1 actif) »'%w,n(pg,'filtersToggle')=='Filtres (1 actif)',n(pg,'filtersToggle'))
        pg.click('#x2hal'); chk('%d px : fenêtre X2HAL dans l’écran'%w,pg.evaluate("(()=>{const r=document.getElementById('x2dlg').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&document.getElementById('x2dlg').scrollWidth<=document.getElementById('x2dlg').clientWidth+1})()")); pg.screenshot(path=OUT+'x2hal%d.png'%w); pg.close()
    pg=page(); pg.add_script_tag(content=AXE); v=pg.evaluate("axe.run(document,{runOnly:['wcag2a','wcag2aa','best-practice']})")['violations']; chk('axe : aucune anomalie',not v,[(x['id'],x['nodes'][0]['target']) for x in v])
    b.close()
srv.terminate(); print('ECHECS:',[a for a,o in res if not o])
