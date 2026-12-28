from commun import *
import subprocess,time
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['python3','-m','http.server','8819','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
axe=AXE
items=[{'key':'K%03d'%i,'itemType':'journalArticle','title':'Étude %d'%i,'date':'2025-01-01','creators':[{'creatorType':'author','firstName':'A','lastName':'B%d'%i}],'flags':{}} for i in range(60)]
res=[]
def chk(n,c): res.append(bool(c)); print('OK  ' if c else 'FAIL',n)
with sync_playwright() as p:
    b=p.chromium.launch()
    for w in (1280,375):
        pg=b.new_page(viewport={'width':w,'height':800}); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        def route(r):
            u=r.request.url
            if u.startswith('http://localhost:8819'):
                if 'public-suivi' in u: return r.fulfill(json={'items':items})
                if 'hal-check' in u: return r.fulfill(json={'matches':{},'docs':[]})
                return r.continue_()
            r.abort()
        pg.route('**/*',route); pg.goto('http://localhost:8819/suivi.html'); pg.wait_for_timeout(1500)
        chk(f'{w} haut: bouton ↑ masqué, ↓ visible', not pg.locator('#goTop').is_visible() and pg.locator('#goBottom').is_visible())
        pg.click('#goBottom'); pg.wait_for_timeout(1500)
        y=pg.evaluate('scrollY'); mx=pg.evaluate('document.documentElement.scrollHeight-innerHeight')
        chk(f'{w} ↓ amène en bas ({y}/{mx})', y>=mx-5)
        chk(f'{w} en bas: ↑ visible, ↓ masqué', pg.locator('#goTop').is_visible() and not pg.locator('#goBottom').is_visible())
        pg.add_script_tag(content=axe); v=pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+":"+v.nodes.length))'); chk(f'{w} axe {v}', v==[])
        chk(f'{w} cible tactile ≥44', pg.evaluate("(()=>{const r=document.getElementById('goTop').getBoundingClientRect();return r.width>=44&&r.height>=44})()"))
        pg.click('#goTop'); pg.wait_for_timeout(1500)
        chk(f'{w} ↑ amène en haut', pg.evaluate('scrollY')==0)
        chk(f'{w} focus sur le contenu', pg.evaluate("document.activeElement.id")=='contenu')
        chk(f'{w} pas de débordement', pg.evaluate('document.documentElement.scrollWidth<=innerWidth')); chk(f'{w} pas d’erreur JS', errs==[])
        pg.screenshot(path=OUT+f'jump{w}.png')
    b.close()
srv.terminate(); print('TOTAL',sum(res),'/',len(res))
