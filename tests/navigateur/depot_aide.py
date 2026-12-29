from commun import *
import subprocess,time,json
from urllib.parse import quote
from playwright.sync_api import sync_playwright
P=8977; srv=subprocess.Popen(['python3','-m','http.server',str(P),'--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1); B=f'http://localhost:{P}'
LIST="const CHERCHEURS="+json.dumps([{'nom':'Marie Durand','actif':True}])+";"
TITRES={'todo':'Arroser les tomates en équipe','hal':'Gouverner un compost partagé','coll':'Planifier le potager en temps de crise','prob':'Mesurer la taille des courgettes'}
ITEMS=[{'key':k,'title':t,'itemType':'journalArticle','date':'2025','issn':'1234-5679','publicationTitle':'Revue inventée','creators':[{'creatorType':'author','firstName':'Marie','lastName':'Durand'}],'doi':''} for k,t in TITRES.items()]
# le statut HAL est simulé à la place de la vraie recherche
STUB="HalStatus.run=(items,cb)=>cb(new Map(items.map(it=>[it.key,{s:it.key}])));"
OPF={'found':True,'title':'Revue inventée','publisher':'Éditeur inventé','url':'https://openpolicyfinder.jisc.ac.uk/','prohibited':False,'paths':[{'versions':['accepted'],'locations':['institutional_repository'],'embargoMonths':0,'fee':False,'conditions':[],'licenses':[]}]}
res=[]
def chk(n,c,i=''): res.append(bool(c)); print('OK  ' if c else 'FAIL',n,'' if c else i)
def page(b,key,w):
    c=b.new_context(viewport={'width':w,'height':900}); pg=c.new_page(); pg.errs=[]; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
    def route(r):
        u=r.request.url
        if not u.startswith(B): return r.abort()
        if u.endswith('/chercheurs.js'): return r.fulfill(body=LIST,content_type='application/javascript; charset=utf-8')
        if u.endswith('/hal-status.js'): return r.fulfill(body=open(os.path.join(ROOT,'hal-status.js'),encoding='utf-8').read()+'\n'+STUB,content_type='application/javascript; charset=utf-8')
        if 'public-suivi' in u: return r.fulfill(json={'items':ITEMS})
        if 'sherpa-check' in u: return r.fulfill(json=OPF) if key else r.fulfill(status=503,json={'error':'no_key'})
        if 'functions/' in u: return r.fulfill(json={'items':[],'matches':{},'docs':[],'on':False})
        r.continue_()
    pg.route('**/*',route); pg.goto(B+'/chercheur.html?nom='+quote('Marie Durand')); pg.wait_for_timeout(1000); return pg
try:
  with sync_playwright() as p:
    b=p.chromium.launch()
    for w in (1280,375,320):
        for key in (False,True):
            pg=page(b,key,w); boxes=sorted(pg.eval_on_selector_all('.aide[data-k]','e=>e.map(x=>x.dataset.k)')); chk(f'{w} bouton : à déposer, hors labo, labo',boxes==['coll','hal','todo'],boxes)
            box=pg.locator('.aide[data-k="todo"]'); box.locator('summary').click(); pg.wait_for_timeout(500); t=' '.join(box.inner_text().split())
            if key: chk(f'{w} avec clé : politique affichée','Éditeur inventé' in t and 'sans embargo' in t,t)
            else: chk(f'{w} sans clé : message simple','pas encore affichée ici' in t and 'clé' not in t,t)
            chk(f'{w} largeur',pg.evaluate('document.documentElement.scrollWidth<=innerWidth')); box.screenshot(path=OUT+f'depot_aide_{w}_{int(key)}.png'); chk(f'{w} JS',pg.errs==[],pg.errs)
            if w!=320:
                pg.add_script_tag(content=AXE); v=pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+" "+v.nodes[0].target))'); chk(f'{w} axe',v==[],v)
    b.close()
finally: srv.terminate()
print('TOTAL',sum(res),'/',len(res))
