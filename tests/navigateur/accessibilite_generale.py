from commun import *
import subprocess,time,json
from playwright.sync_api import sync_playwright
P=8831
srv=subprocess.Popen(['python3','-m','http.server',str(P),'--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
axe=AXE
A=lambda n:{'creatorType':'author','firstName':n.split(' ')[0],'lastName':' '.join(n.split(' ')[1:])}
import re
names=re.findall(r'"nom": "([^"]+)"',open(ROOT+'/chercheurs.js').read())
items=[{'key':'K%03d'%i,'itemType':['journalArticle','book','bookSection','conferencePaper'][i%4],'title':'Étude %d management public'%i,'date':'%d-01-01'%(2018+i%8),'creators':[A(names[i%len(names)]),A(names[(i*3+1)%len(names)])],'flags':{'hal_create':'yes'}} for i in range(60)]
res=[]
def chk(n,c,i=''): res.append(bool(c)); print('OK  ' if c else 'FAIL',n,'' if c else i)
with sync_playwright() as p:
    b=p.chromium.launch()
    def page(u,w=1280,**k):
        cx=b.new_context(viewport={'width':w,'height':850},**k); pg=cx.new_page(); pg.errs=[]; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
        def route(r):
            x=r.request.url
            if x.startswith('http://localhost:%d'%P):
                if 'public-suivi' in x: return r.fulfill(json={'items':items})
                if 'hal-check' in x: return r.fulfill(json={'matches':{},'docs':[]})
                return r.continue_()
            r.abort()
        pg.route('**/*',route); pg.goto('http://localhost:%d/%s'%(P,u)); pg.wait_for_timeout(1500); return pg
    def ax(pg): 
        pg.add_script_tag(content=axe); return pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+":"+v.nodes.length+" "+v.nodes[0].target))')
    fits=lambda pg: pg.evaluate('document.documentElement.scrollWidth-innerWidth')
    for w in (1280,375,320):
        pg=page('suivi.html',w); pg.click('#foldCharts > summary'); pg.wait_for_timeout(900)
        chk(f'suivi {w} canvas nommés', pg.evaluate("[...document.querySelectorAll('canvas')].every(c=>c.getAttribute('role')==='img'&&c.getAttribute('aria-label'))"))
        chk(f'suivi {w} 2 tableaux de valeurs', pg.locator('.chart-data tbody').count()==2)
        s=pg.evaluate("[...document.querySelectorAll('#foldCharts .chart-data')].map(t=>[...t.querySelectorAll('td')].reduce((a,c)=>a+ +c.textContent,0))"); chk(f'suivi {w} totaux 60', s==[60,60], s)
        pg.click('.chart-data summary'); pg.wait_for_timeout(200); chk(f'suivi {w} tableau en lignes', pg.evaluate("getComputedStyle(document.querySelector('.chart-data td')).display")=='table-cell')
        chk(f'suivi {w} pas de débordement', fits(pg)<=0, fits(pg)); v=ax(pg); chk(f'suivi {w} axe', v==[], v); chk(f'suivi {w} JS', pg.errs==[], pg.errs)
        chk(f'suivi {w} titres h2', pg.locator('h2').count()>=2)
        pg.locator('#foldCharts').scroll_into_view_if_needed(); pg.screenshot(path=OUT+f'l3_suivi{w}.png')
    for w in (1280,375):
        pg=page('collaborations.html',w)
        c=pg.evaluate("""()=>{const s=document.getElementById('svg').getBoundingClientRect();return [...document.querySelectorAll('.node:not(.nolabel)')].filter(n=>{const r=n.querySelector('text').getBoundingClientRect();return r.left<s.left-1||r.right>s.right+1||r.top<s.top-1||r.bottom>s.bottom+1}).length}"""); chk(f'collab {w} aucun nom coupé', c==0, c)
        m=pg.evaluate("Math.min(...[...document.querySelectorAll('.hit')].map(h=>h.getBoundingClientRect().width))"); chk(f'collab {w} cibles ≥ 24 px', m>=24, m)
        pg.locator('.node').nth(2).focus(); pg.wait_for_timeout(250)
        chk(f'collab {w} noms estompés lisibles', pg.evaluate("(()=>{const n=document.querySelector('.node:not(.on)');return n?getComputedStyle(n).opacity+getComputedStyle(n.querySelector('text')).fill:''})()") in ('1rgb(107, 100, 87)',''))
        pg.screenshot(path=OUT+f'l3_collab{w}.png',full_page=False)
        pg.locator('#svg').screenshot(path=OUT+f'l3_svg{w}.png')
        pg.keyboard.press('Enter'); pg.wait_for_timeout(200); chk(f'collab {w} annonce courte', 'détail affiché' in pg.text_content('#detail-say'))
        pg.locator('.jump').focus(); chk(f'collab {w} lien de saut visible au focus', pg.locator('.jump').bounding_box()['height']>15); pg.keyboard.press('Enter'); pg.wait_for_timeout(200); chk(f'collab {w} saut', pg.evaluate('document.activeElement.id')=='h-people')
        v=ax(pg); chk(f'collab {w} axe', v==[], v); chk(f'collab {w} JS', pg.errs==[], pg.errs)
    for w in (1280,375,320):
        pg=page('chercheur.html?nom='+names[0].replace(' ','%20'),w); chk(f'fiche {w} tableau', pg.locator('.chart-data tbody tr').count()>0); chk(f'fiche {w} déborde pas', fits(pg)<=0, fits(pg)); v=ax(pg); chk(f'fiche {w} axe', v==[], v); chk(f'fiche {w} JS', pg.errs==[], pg.errs)
        pg=page('auth.html',w); chk(f'auth {w} déborde pas', fits(pg)<=0); v=ax(pg); chk(f'auth {w} axe', v==[], v); pg.screenshot(path=OUT+f'l3_auth{w}.png')
    pg=page('admin.html',320); pg.evaluate("document.getElementById('app').hidden=false;document.querySelectorAll('.account [hidden]').forEach(e=>e.hidden=false);document.getElementById('autoBackups').innerHTML='<option>sauvegarde du 26/12/2026 à 03:30 (1 234 notices, 1,2 Mo)</option>'"); chk('admin 320', fits(pg)<=0, fits(pg))
    import glob,os
    for f in sorted(glob.glob(ROOT+'/*.html')):
        n=os.path.basename(f); pg=page(n,320); chk('320 '+n, fits(pg)<=0, fits(pg)); pg.context.close()
        pg=page(n,1280,reduced_motion='reduce'); r=pg.evaluate("document.getAnimations().length"); op=pg.evaluate("[...document.querySelectorAll('.topnav,.page-head,form,.controls-block')].every(e=>getComputedStyle(e).opacity==='1')"); chk('animations réduites '+n, r==0 and op, (r,op)); pg.context.close()
    pg=page('index.html',375,has_touch=True,is_mobile=True)
    for i in range(pg.locator('abbr[data-def]').count()):
        a=pg.locator('abbr[data-def]').nth(i); a.scroll_into_view_if_needed(); a.tap(); pg.wait_for_timeout(500); chk(f'infobulle au toucher {i}', pg.locator('#tip').is_visible())
    pg=page('index.html'); a=pg.locator('abbr[data-def]').nth(1); a.hover(); pg.wait_for_timeout(100); bb=pg.locator('#tip').bounding_box(); pg.mouse.move(bb['x']+20,bb['y']+10,steps=4); pg.wait_for_timeout(400); chk('infobulle survolable', pg.locator('#tip').is_visible()); pg.keyboard.press('Escape'); chk('Échap ferme', not pg.locator('#tip').is_visible())
    pg=page('import.html'); pg.screenshot(path=OUT+'l3_import.png')
    b.close()
srv.terminate(); print('TOTAL',sum(res),'/',len(res))
