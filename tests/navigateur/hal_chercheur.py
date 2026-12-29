from commun import *
import subprocess,time,json
from urllib.parse import quote,urlparse,parse_qs
from playwright.sync_api import sync_playwright
P=8945; srv=subprocess.Popen(['python3','-m','http.server',str(P),'--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1); B=f'http://localhost:{P}'
LIST="const CHERCHEURS="+json.dumps([{'nom':'Marie Durand','actif':True,'orcid':'https://orcid.org/0000-0002-1825-0097','idref':'https://www.idref.fr/123456789','variantes':['Marie Lenoir']},{'nom':'Alix Fictif','actif':True,'idhal':'alix-fictif'},{'nom':'Paul Ancien','actif':False}],ensure_ascii=False)+";"
D=lambda i,t,by='nom',names=('Marie Durand','Zoé Externe'),**k:{'id':f'hal-0000000{i}','uri':f'https://hal.science/hal-0000000{i}','doi':'','title':t,'year':2020,'type':'ART','authors':[n.split(' ')[-1] for n in names],'full':list(names),'inColl':False,'by':by,**k}
DOCS=[D(1,'Notice reconnue par identifiant, sur les ruches','id'),D(2,'Notice de la collection, sur les vergers municipaux',inColl=True),D(3,'Notice cosignée avec le laboratoire, sur les serres',names=('Marie Durand','Fictif Alix')),D(4,'Planifier le potager en temps de crise'),D(5,'Homonyme <img src=x onerror=window.XSS=1> en astrophysique'),D(6,'Communication sur les carottes administratives','id',type='COMM')]
ITEMS=[{'key':'AAAAAAAA','title':'Planifier le potager en temps de crise','itemType':'journalArticle','date':'2020','creators':[{'creatorType':'author','firstName':'Marie','lastName':'Durand'}],'doi':''}]
res=[]
def chk(n,c,i=''): res.append(bool(c)); print('OK  ' if c else 'FAIL',n,'' if c else i)
def page(b,nom,ans,w=1280,st=200):
    c=b.new_context(viewport={'width':w,'height':900}); pg=c.new_page(); pg.errs=[]; pg.q=[]; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
    def route(r):
        u=r.request.url
        if not u.startswith(B): return r.abort()
        if u.endswith('/chercheurs.js'): return r.fulfill(body=LIST,content_type='application/javascript; charset=utf-8')
        if 'mode=author' in u: pg.q.append(parse_qs(urlparse(u).query)); return r.fulfill(status=st,json=ans)
        if 'public-suivi' in u: return r.fulfill(json={'items':ITEMS})
        if 'hal-notices' in u: pg.ids=json.loads(r.request.post_data)['ids']; return r.fulfill(json={'items':[{'halId':i,'ok':True,'item':{'pubType':'journalArticle','title':'Notice '+i,'authors':[{'firstName':'Marie','lastName':'Durand'}],'date':'2020','publication':'Revue A'}} for i in pg.ids]})
        if 'functions/' in u: return r.fulfill(json={'items':[],'matches':{},'docs':[],'on':False})
        r.continue_()
    pg.route('**/*',route); pg.goto(B+'/chercheur.html?nom='+quote(nom)); pg.wait_for_timeout(1000); return pg
def ax(pg): pg.add_script_tag(content=AXE); return pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+" "+v.nodes[0].target))')
T=lambda pg,s='#halx':' '.join(pg.inner_text(s).split())
try:
  with sync_playwright() as p:
    b=p.chromium.launch(); pg=page(b,'Marie Durand',{'via':'identifiant','docs':DOCS}); t=T(pg); q=pg.q[0]
    chk('demande',q.get('orcid')==['0000-0002-1825-0097'] and q.get('idref')==['123456789'] and q.get('nom')==['Marie Durand|Marie Lenoir'],q); chk('comptes sans l’homonyme','5 notices trouvées' in t and '4 absentes de Zotero' in t,t); chk('invitation à l’idHAL','Comment créer son idHAL' in t and 'ORCID' in t,t)
    chk('homonyme à part, replié','1 notice à vérifier' in t and not pg.is_visible('#halx details li') and pg.evaluate('window.XSS') is None); chk('déjà dans Zotero : pas proposée',pg.locator('#halx a[aria-label^="Importer : Planifier"]').count()==0); chk('communication : formulaire',pg.get_attribute('#halx a[aria-label^="À déclarer"]','href')=='/conference.html?nom=Marie%20Durand')
    pg.click('#halx summary'); chk('homonyme visible au clic',pg.is_visible('#halx details li') and 'Homonyme <img' in T(pg,'#halx details')); v=ax(pg); chk('axe',v==[],v); pg.locator('#halx').screenshot(path=OUT+'halx.png'); chk('JS',pg.errs==[],pg.errs)
    pg.click('#halx a[aria-label^="Importer : Notice de la collection"]'); pg.wait_for_url('**/import.html?*'); pg.wait_for_timeout(900); chk('import d’une notice',pg.ids==['hal-00000002'] and pg.locator('#rows tr').count()==1 and pg.input_value('#declarant')=='Marie Durand',(pg.ids,pg.input_value('#declarant')))
    pg.go_back(); pg.wait_for_timeout(1000); pg.click('#halx a:has-text("Importer les")'); pg.wait_for_url('**/import.html?*'); pg.wait_for_timeout(900); chk('import groupé',pg.ids==['hal-00000001','hal-00000002','hal-00000003'] and pg.locator('#rows tr').count()==3,pg.ids)
    pg=page(b,'Alix Fictif',{'via':'idhal','docs':[D(7,'Une notice par idHAL','id',names=('Alix Fictif',))]}); t=T(pg); chk('avec idHAL : pas d’invitation','1 notice trouvée' in t and 'Comment créer' not in t,t)
    pg=page(b,'Alix Fictif',{'via':'nom','docs':[]}); t=T(pg); chk('idHAL sans résultat : signalé','peut-être mal écrit' in t and '0 notice trouvée' in t,t)
    pg=page(b,'Paul Ancien',{'via':'nom','docs':[D(8,'Notice d’un ancien membre',names=('Paul Ancien',),inColl=True)]}); chk('ancien membre : pas d’import','Notice d’un ancien membre' in T(pg) and pg.locator('#halx a:has-text("Importer")').count()==0)
    pg=page(b,'Marie Durand',{},st=502); chk('HAL muet : dit clairement','HAL ne répond pas' in T(pg),T(pg)); chk('JS panne',pg.errs==[],pg.errs)
    for w in (375,320): pg=page(b,'Marie Durand',{'via':'identifiant','docs':DOCS},w=w); pg.click('#halx summary'); chk(f'{w}',pg.evaluate('document.documentElement.scrollWidth<=innerWidth')); pg.locator('#halx').screenshot(path=OUT+f'halx{w}.png'); v=ax(pg); chk(f'axe {w}',v==[],v)
    b.close()
finally: srv.terminate()
print('TOTAL',sum(res),'/',len(res))
