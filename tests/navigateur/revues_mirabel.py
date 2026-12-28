from commun import *
import subprocess,time,json,urllib.request
from playwright.sync_api import sync_playwright
P=8851
S=[subprocess.Popen(['python3','-m','http.server',str(P),'--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL),subprocess.Popen(['node',ICI+'/serveurs/mirabel.js'])]; time.sleep(1.5)
axe=AXE; items=json.load(open(ICI+'/donnees/notices.json')); items.append({'key':'B1','itemType':'book','title':'Livre','date':'2024','creators':[],'publisher':'EMS','flags':{}})
res=[]
def chk(n,c,i=''): res.append(bool(c)); print('OK  ' if c else 'FAIL',n,'' if c else i)
try:
  with sync_playwright() as p:
    b=p.chromium.launch()
    def page(u,w=1280,down=False):
        pg=b.new_page(viewport={'width':w,'height':900}); pg.errs=[]; pg.rev=[]; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
        def route(r):
            x=r.request.url
            if x.startswith('http://localhost:%d'%P):
                if 'revues-mirabel' in x:
                    pg.rev.append(x)
                    if down: return r.fulfill(status=502,json={'error':'x'})
                    return r.fulfill(content_type='application/json',body=urllib.request.urlopen(x.replace(':%d/.netlify/functions/revues-mirabel'%P,':8852/')).read().decode())
                if 'public-suivi' in x: return r.fulfill(json={'items':items})
                if 'hal-check' in x: return r.fulfill(json={'matches':{},'docs':[]})
                return r.continue_()
            r.abort()
        pg.route('**/*',route); pg.goto('http://localhost:%d/%s'%(P,u)); pg.wait_for_timeout(1500); return pg
    def ax(pg): pg.add_script_tag(content=axe); return pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+" "+v.nodes[0].target))')
    for w in (1280,375,320):
        pg=page('suivi.html',w); chk(f'{w} rien demandé avant ouverture',pg.rev==[])
        pg.click('.jumps a[data-open=foldRevues]'); pg.wait_for_timeout(1800); t=pg.inner_text('#revRows')
        chk(f'{w} 12 revues',pg.locator('#revRows tr').count()==12); chk(f'{w} GMP en tête','Gestion et management public' in pg.inner_text('#revRows tr:first-child')); chk(f'{w} MI réunie','Aussi saisie' in t); mi=pg.locator('#revRows tr',has_text='Management international').first.inner_text(); chk(f'{w} MI rang 2','Non classée' not in mi and '2' in mi,mi); chk(f'{w} total libre','en libre accès' in pg.inner_text('#revIntro'),pg.inner_text('#revIntro'))
        chk(f'{w} RFG',all(k in t for k in ('John Libbey','Libre après 2 ans','0 sur 3 en libre')),t[:900])
        pg.click('#revMore'); chk(f'{w} toutes',pg.locator('#revRows tr').count()==47,pg.locator('#revRows tr').count()); chk(f'{w} libre','1 sur 1 en libre' in pg.inner_text('#revRows'))
        chk(f'{w} éditeur de livre','EMS' in pg.inner_text('#publisherList')); n=len(pg.rev)
        if w>740: 
            pg.fill('#q','Szostak'); pg.wait_for_timeout(500); chk('suit les filtres',pg.locator('#revRows tr').count()<30); chk('pas de nouvel appel',len(pg.rev)==n); pg.fill('#q',''); pg.wait_for_timeout(400)
        chk(f'{w} déborde pas',pg.evaluate('document.documentElement.scrollWidth-innerWidth')<=0,pg.evaluate('document.documentElement.scrollWidth-innerWidth')); v=ax(pg); chk(f'{w} axe',v==[],v); chk(f'{w} JS',pg.errs==[],pg.errs)
        pg.evaluate("document.getElementById('foldRevues').scrollIntoView()"); pg.wait_for_timeout(300); pg.screenshot(path=OUT+f'rev{w}.png')
        pg.click('#foldCharts > summary'); pg.wait_for_timeout(700); chk(f'{w} graphiques',pg.locator('.chart-data').count()==2)
    pg=page('suivi.html',down=True); pg.click('#foldRevues > summary'); pg.wait_for_timeout(900); chk('panne : tableau et message','ne répond pas' in pg.inner_text('#revSource') and pg.locator('#revRows tr').count()==12 and 'Gestion et' in pg.inner_text('#revRows')); chk('panne JS',pg.errs==[],pg.errs)
    for w in (1280,375):
        pg=page('controle.html',w); pg.wait_for_timeout(1500); t=pg.inner_text('#list'); chk(f'contrôle {w}',all(k in t for k in ('Traduction probable','(16)','ISSN d’une autre revue','Revue arrêtée')),t[:600])
        pg.evaluate("document.querySelectorAll('#list details').forEach(d=>d.open=true)"); t=pg.inner_text('#list'); chk('proposition','proposition' in t and 'liste FNEGE' in t or 'Mir@bel)' in t); chk('titre suivant','Management & prospective' in t)
        v=ax(pg); chk('axe',v==[],v); chk('JS',pg.errs==[],pg.errs); chk('déborde pas',pg.evaluate('document.documentElement.scrollWidth<=innerWidth')); 
        pg.locator('summary',has_text='Traduction').scroll_into_view_if_needed(); pg.screenshot(path=OUT+f'ctl{w}.png')
    pg=page('controle.html',down=True); chk('contrôle panne','Traduction probable' in pg.inner_text('#list') and 'incomplet' in pg.inner_text('#revSrc')); chk('JS',pg.errs==[],pg.errs)
    b.close()
finally:
  for s in S: s.terminate()
print('TOTAL',sum(res),'/',len(res))
