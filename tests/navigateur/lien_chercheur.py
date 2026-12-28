from commun import *
import subprocess,time,json
from urllib.parse import quote
from playwright.sync_api import sync_playwright
P=8944; srv=subprocess.Popen(['python3','-m','http.server',str(P),'--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1); B=f'http://localhost:{P}'
LIST="const CHERCHEURS="+json.dumps([{'nom':'Marie Durand-Petit','actif':True,'variantes':['Marie Durand']},{'nom':'Élodie d’Exemple','actif':True},{'nom':'Paul Ancien','actif':False,'depart':'2020'}],ensure_ascii=False)+";"
STUB="""window.netlifyIdentity=(function(){const h={};let u={email:'admin@labo.fr',jwt:async()=>'tok'};return {on:(e,f)=>{h[e]=f},init:()=>{setTimeout(()=>h.init&&h.init(u),10)},currentUser:()=>u,open:()=>{},close:()=>{},logout:()=>{}}})();"""
res=[]
def chk(n,c,i=''): res.append(bool(c)); print('OK  ' if c else 'FAIL',n,'' if c else i)
def page(b,url,w=1280,init='',perm=None):
    c=b.new_context(viewport={'width':w,'height':900},permissions=perm or []); pg=c.new_page(); pg.errs=[]; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
    if init: pg.add_init_script(init)
    def route(r):
        u=r.request.url
        if 'identity.netlify.com' in u: return r.fulfill(body=STUB,content_type='application/javascript')
        if not u.startswith(B): return r.abort()
        if u.endswith('/chercheurs.js'): return r.fulfill(body=LIST,content_type='application/javascript; charset=utf-8')
        if 'admin-chercheurs' in u and 'functions' in u: return r.fulfill(json={'list':json.loads(LIST[17:-1]),'current':{'key':'v/1'},'history':[],'fromBackup':False})
        if 'functions/' in u: return r.fulfill(json={'items':[],'matches':{},'docs':[],'on':False})
        r.continue_()
    pg.route('**/*',route); pg.goto(B+url); pg.wait_for_timeout(700); return pg
def ax(pg): pg.add_script_tag(content=AXE); return pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+" "+v.nodes[0].target))')
fits=lambda pg:pg.evaluate('document.documentElement.scrollWidth<=innerWidth')
try:
  with sync_playwright() as p:
    b=p.chromium.launch(); N='Marie Durand-Petit'
    pg=page(b,'/chercheur.html?nom='+quote(N)); chk('fiche : trois boutons',pg.is_visible('#act') and pg.locator('#act a').count()==3 and pg.input_value('#who')==N); c=pg.evaluate("[...document.querySelectorAll('#act a')].map(a=>{const s=getComputedStyle(a);return [s.color,s.backgroundColor]})"); chk('fiche : texte des boutons visible',all(x!=y for x,y in c) and c[0][0]=='rgb(255, 255, 255)',c); v=ax(pg); chk('axe fiche',v==[],v); pg.screenshot(path=OUT+'lien1.png')
    for i,(a,f) in enumerate((('#act-pub','publication'),('#act-conf','conference'),('#act-imp','import'))):
        pg=page(b,'/chercheur.html?nom='+quote(N)); pg.click(a); pg.wait_for_url(f'**/{f}.html?nom=*'); pg.wait_for_timeout(500); chk(f+' : nom choisi',pg.input_value('#declarant')==N and pg.locator('#linked-name').count()==1,pg.input_value('#declarant'))
        chk(f+' : non retenu',pg.evaluate("localStorage.getItem('larequoi.declarant')") is None); chk(f+' JS',pg.errs==[],pg.errs); v=ax(pg); chk(f+' axe',v==[],v)
        if f=='publication': pg.evaluate("document.getElementById('declarant').scrollIntoView({block:'center'})"); pg.wait_for_timeout(300); pg.screenshot(path=OUT+'lien2.png')
        if f!='import': pg.select_option('#declarant','Élodie d’Exemple'); chk(f+' : modifiable',pg.locator('#linked-name').count()==0 and pg.evaluate("localStorage.getItem('larequoi.declarant')")=='Élodie d’Exemple')
        # le lien l'emporte sur le dernier nom retenu, sans le remplacer ; un nom inconnu ou ancien ne change rien
        pg=page(b,f'/{f}.html?nom='+quote('elodie d’exemple'),init=f"localStorage.setItem('larequoi.declarant','{N}')"); chk(f+' : lien prioritaire, sans accent',pg.input_value('#declarant')=='Élodie d’Exemple' and pg.evaluate("localStorage.getItem('larequoi.declarant')")==N,pg.input_value('#declarant'))
        for bad in ('Inconnue <img src=x onerror=window.XSS=1>','Paul Ancien',''): pg=page(b,f'/{f}.html?nom='+quote(bad),init=f"localStorage.setItem('larequoi.declarant','{N}')"); chk(f'{f} : « {bad[:12]} » sans effet',pg.input_value('#declarant')==N and pg.locator('#linked-name').count()==0 and pg.evaluate('window.XSS') is None)
        pg=page(b,f'/{f}.html'); chk(f+' : sans lien, comme avant',pg.input_value('#declarant')=='' and pg.locator('#linked-name').count()==0)
    pg=page(b,'/chercheur.html?nom='+quote('Paul Ancien')); chk('ancien membre : pas de bouton',pg.is_hidden('#act') and pg.input_value('#who')=='Paul Ancien'); pg=page(b,'/chercheur.html?nom='+quote('Marie Durand')); chk('ancien nom : le lien marche encore',pg.input_value('#who')==N and quote(N) in pg.get_attribute('#act-pub','href')); pg=page(b,'/chercheur.html'); chk('sans nom',pg.is_hidden('#act') and pg.errs==[],pg.errs)
    # Admin
    pg=page(b,'/admin-chercheurs.html',perm=['clipboard-read','clipboard-write']); chk('Admin : lien des membres actifs seulement',pg.locator('[data-link]').count()==2 and pg.locator('#rows tr').count()==3); pg.click(f'[aria-label="Copier le lien de {N}"]'); pg.wait_for_timeout(200); chk('lien copié',pg.evaluate('navigator.clipboard.readText()')==B+'/chercheur.html?nom='+quote(N) and 'copié' in pg.inner_text('#msg'),pg.inner_text('#msg')); v=ax(pg); chk('axe admin',v==[],v); pg.screenshot(path=OUT+'lien3.png')
    pg=page(b,'/admin-chercheurs.html',init="Object.defineProperty(navigator,'clipboard',{value:undefined})"); pg.locator('[data-link]').first.click(); pg.wait_for_timeout(200); chk('copie impossible : lien affiché','/chercheur.html?nom=' in pg.inner_text('#msg'),pg.inner_text('#msg')); chk('JS admin',pg.errs==[],pg.errs)
    for w in (375,320):
        for u in ('/chercheur.html?nom=','/publication.html?nom=','/admin-chercheurs.html?x='): pg=page(b,u+quote(N),w=w); chk(f'{w} {u[:14]}',fits(pg)); 
        pg=page(b,'/chercheur.html?nom='+quote(N),w=w); pg.screenshot(path=OUT+f'lien{w}.png')
    b.close()
finally: srv.terminate()
print('TOTAL',sum(res),'/',len(res))
