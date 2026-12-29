"""Champs trop longs signalés avant l'envoi (deux formulaires, import), page d'activation, directions d'ouvrage dans l'export X2HAL. Données inventées."""
from commun import *
import subprocess,time
from playwright.sync_api import sync_playwright
P=8957; B=f'http://localhost:{P}'
srv=subprocess.Popen(['python3','-m','http.server',str(P),'--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
def ok(c,m,i=''): print('OK  ' if c else 'FAIL',m,'' if c else i)
N=lambda s:' '.join(s.replace('\u202f',' ').split())
C=lambda t,n,f:{'creatorType':t,'lastName':n,'firstName':f}
ITEMS=[{'key':'AAAAAAA1','itemType':'book','title':'Ouvrage collectif inventé','date':'2025','language':'fr','publisher':'Presses imaginaires','creators':[C('editor','Martin','Paul')],'flags':{},'tags':[]},
 {'key':'AAAAAAA2','itemType':'journalArticle','title':'Article inventé','date':'2025','language':'fr','publicationTitle':'Revue inventée','creators':[C('author','Durand','Marie')],'flags':{},'tags':[]}]
FAUX="window.netlifyIdentity={on:(e,f)=>{if(e==='init')setTimeout(()=>f(null),0)},init(){},open(){},currentUser:()=>null,gotrue:{}}"
try:
  with sync_playwright() as p:
    b=p.chromium.launch()
    for w in (1280,375,320):
        pg=b.new_page(viewport={'width':w,'height':850}); errs=[]; sent=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        def route(r):
            u=r.request.url
            if 'netlify-identity-widget' in u: return r.fulfill(content_type='text/javascript',body=FAUX)
            if not u.startswith(B): return r.abort()
            if 'zotero-create-item' in u: sent.append(1); return r.fulfill(json={'ok':True})
            if 'public-suivi' in u: return r.fulfill(json={'items':ITEMS})
            if 'functions/' in u: return r.fulfill(json={'items':[],'matches':{}})
            r.continue_()
        pg.route('**/*',route); wide=lambda: pg.evaluate('document.documentElement.scrollWidth')<=w
        def axe(m): pg.evaluate(AXE); v=pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+" "+v.nodes[0].target))'); ok(not v,f'{w} {m} : axe',v)
        pg.goto(B+'/publication.html'); pg.wait_for_timeout(300); pg.select_option('[name=pubType]','bookSection')
        pg.fill('[name=title]','Un chapitre inventé'); pg.fill('[name=sectionPublisher]','x'*301); pg.fill('[name=sectionIsbn]','9'*201); pg.fill('[name=keywords]','; '.join('mot %d'%i for i in range(101))); pg.click('form [type=submit]'); pg.wait_for_timeout(500)
        e=lambda n: N(pg.inner_text('#err-'+n)) if pg.locator('#err-'+n).count() else ''
        ok(e('sectionPublisher')=='Éditeur trop long : 301 caractères, 300 au plus.' and 'ISBN trop long' in e('sectionIsbn') and 'Trop de mots-clés : 101, 100' in e('keywords') and not sent,f'{w} publication : trois champs signalés, rien d’envoyé',[e(x) for x in ('sectionPublisher','sectionIsbn','keywords')])
        pg.fill('[name=sectionPublisher]','Presses imaginaires'); ok(e('sectionPublisher')=='',f'{w} message retiré à la correction'); ok(wide(),f'{w} publication sans débordement'); pg.screenshot(path=OUT+f'publication_{w}.png',full_page=True); axe('publication')
        pg.goto(B+'/conference.html'); pg.wait_for_timeout(300); pg.fill('[name=conferenceName]','x'*501); pg.click('form [type=submit]'); pg.wait_for_timeout(500)
        ok('Nom de la manifestation trop long : 501' in e('conferenceName'),f'{w} conférence : nom trop long signalé',e('conferenceName'))
        pg.goto(B+'/import.html'); csv='type;titre;auteurs;date;revue_ouvrage_ou_manifestation;editeur\nlivre;Un livre inventé;Durand, Marie;2025;;'+'x'*301+'\n'
        pg.set_input_files('#file',{'name':'a.csv','mimeType':'text/plain','buffer':csv.encode()}); pg.wait_for_timeout(900); ok('éditeur trop long (300 caractères au plus)' in N(pg.inner_text('#card-preview')),f'{w} import : éditeur trop long bloqué',N(pg.inner_text('#card-preview'))[:500]); ok(wide(),f'{w} import sans débordement'); pg.screenshot(path=OUT+f'import_{w}.png',full_page=True)
        pg.goto(B+'/auth.html'); pg.wait_for_timeout(500); t=N(pg.inner_text('main')); ok('a été détecté' not in t and 'Aucune invitation dans l’adresse' in t,f'{w} activation : un seul message',t); ok(wide(),f'{w} activation sans débordement'); pg.screenshot(path=OUT+f'auth_{w}.png'); axe('activation')
        pg.goto(B+'/suivi.html'); pg.wait_for_timeout(900)
        pg.evaluate("i=>HalBib.open(i,new Map(i.map(x=>[x.key,{s:'todo'}])),'essai')",ITEMS); t=N(pg.inner_text('#x2fix')); ok('Directions d’ouvrage : 1 notice' in t and '« Éditeur scientifique »' in t and 'À corriger de préférence' not in t,f'{w} X2HAL : direction d’ouvrage signalée',t)
        pg.click('#x2fix summary'); ok('Martin, Paul' in pg.inner_text('#x2fix') and pg.evaluate("(d=>d.scrollWidth<=d.clientWidth+1)(document.getElementById('x2dlg'))"),f'{w} X2HAL : nom affiché, sans débordement'); pg.screenshot(path=OUT+f'x2hal_{w}.png'); ok(not errs,f'{w} aucune erreur JS',errs); pg.close()
    b.close()
finally: srv.terminate()
