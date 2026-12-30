from commun import *
import subprocess,time,json
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['python3','-m','http.server','8806','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
STUB="""window.netlifyIdentity=(function(){const h={};let u={email:'a@b.fr',jwt:async()=>'t'};return {on:(e,f)=>{h[e]=f},init:()=>{setTimeout(()=>h.init&&h.init(u),10)},currentUser:()=>u,open:()=>{},close:()=>{},logout:()=>{}}})();"""
axe=AXE
pages=['index','publication','conference','import','cv','suivi','collaborations','theses','controle','chercheur','aide','admin','actualites','admin-linkedin']
ext=set(); BK=b'{"count":1,"items":[]}'
with sync_playwright() as p:
    b=p.chromium.launch()
    for w in (1280,375):
        for n in pages:
            ctx=b.new_context(viewport={'width':w,'height':900},accept_downloads=True); pg=ctx.new_page(); errs=[]
            pg.on('pageerror',lambda e:errs.append(str(e)))
            def route(r):
                u=r.request.url
                if 'identity.netlify.com' in u: return r.fulfill(body=STUB,content_type='application/javascript')
                if not u.startswith('http://localhost:8806'): ext.add(u[:70]); return r.abort()
                if '/.netlify/functions/admin-backup' in u: return r.fulfill(body=BK,headers={'Content-Disposition':'attachment; filename="sauvegarde-zotero-2026-12-26.json.gz"','Content-Type':'application/json'})
                if '/.netlify/functions/' in u: return r.fulfill(json={'items':[],'count':0,'results':[]})
                return r.continue_()
            pg.route('**/*',route); pg.goto(f'http://localhost:8806/{n}.html'); pg.wait_for_timeout(700)
            pg.evaluate(axe); v=pg.evaluate("axe.run().then(r=>r.violations.map(v=>v.id+':'+v.nodes.length))")
            nav=pg.evaluate("[...document.querySelectorAll('nav.topnav a')].map(a=>a.textContent.trim()).join('|')")
            print(w,n,'| axe',v,'| débord',pg.evaluate('document.documentElement.scrollWidth')-w,'| erreurs JS',errs,'| header',pg.evaluate("document.querySelector('header.institution-bar')?1:0"),'main',pg.evaluate("document.querySelector('main')?1:0"),'| nav',nav.count('|')+1,'| police',pg.evaluate("getComputedStyle(document.body).fontFamily.slice(0,20)"))
            if n=='admin' and w==1280:
                with pg.expect_download() as d: pg.click('#backupBtn')
                print('   sauvegarde →',d.value.suggested_filename,'|',pg.inner_text('#msg'))
            ctx.close()
    print('EXTERNES:',ext)
srv.terminate()
