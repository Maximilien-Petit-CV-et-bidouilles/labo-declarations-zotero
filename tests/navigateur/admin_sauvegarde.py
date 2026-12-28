from commun import *
import subprocess,time,json,gzip
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['python3','-m','http.server','8810','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
STUB="""window.netlifyIdentity=(function(){const h={};let u={email:'admin@labo.fr',jwt:async()=>'tok'};return {on:(e,f)=>{h[e]=f},init:()=>{setTimeout(()=>h.init&&h.init(window.__loggedout?null:u),10)},currentUser:()=>window.__loggedout?null:u,open:()=>{window.__opened=1},close:()=>{},logout:()=>{}}})();"""
axe=AXE
ok=lambda c,m:print(('OK  ' if c else 'FAIL'),m)
state={'list':['zotero-2026-12-27.json.gz','zotero-2026-12-26.json.gz'],'incomplete':False}
with sync_playwright() as p:
    b=p.chromium.launch()
    for w in (1280,375):
        ctx=b.new_context(viewport={'width':w,'height':900},accept_downloads=True); pg=ctx.new_page(); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e)))
        def rt(r):
            u=r.request.url
            if 'identity.netlify.com' in u: return r.fulfill(body=STUB,content_type='application/javascript')
            if not u.startswith('http://localhost'): return r.abort()
            if 'admin-backup?list=1' in u: return r.fulfill(json={'backups':state['list']})
            if 'admin-backup?get=' in u: return r.fulfill(body=gzip.compress(b'{"x":1}'),headers={'Content-Type':'application/gzip','Content-Disposition':'attachment; filename="sauvegarde-zotero-2026-12-27.json.gz"'})
            if 'admin-items' in u: return r.fulfill(json={'items':[],'count':0,'complete':not state['incomplete']})
            if '/.netlify/' in u: return r.fulfill(json={})
            r.continue_()
        pg.route('**/*',rt); pg.goto('http://localhost:8810/admin.html'); pg.wait_for_timeout(900)
        opts=pg.eval_on_selector_all('#autoBackups option','o=>o.map(x=>x.textContent)')
        ok(len(opts)==2 and '27/12/2026' in opts[0],f'{w}px liste: {opts}')
        ok(pg.is_visible('#autoBackupDl'),'bouton visible')
        with pg.expect_download() as d: pg.click('#autoBackupDl')
        ok(d.value.suggested_filename=='sauvegarde-zotero-2026-12-27.json.gz','téléchargement '+d.value.suggested_filename)
        pg.wait_for_timeout(300); print('   msg:',pg.inner_text('#msg')[:90])
        v=pg.evaluate(axe) and pg.evaluate("axe.run().then(r=>r.violations.map(v=>v.id+':'+v.nodes.length))"); ok(v==[],f'axe {v}')
        ok(pg.evaluate('document.documentElement.scrollWidth')<=w,'pas de débord'); ok(not errs,f'erreurs JS {errs}')
        state['incomplete']=True; pg.click('#refresh'); pg.wait_for_timeout(700)
        ok('incomplète' in pg.inner_text('#msg'),'alerte liste incomplète'); state['incomplete']=False
        state['list']=[]; pg.reload(); pg.wait_for_timeout(900)
        ok(pg.is_disabled('#autoBackupDl') and 'Aucune' in pg.inner_text('#autoBackups'),'aucune sauvegarde : bouton désactivé'); state['list']=['zotero-2026-12-27.json.gz','zotero-2026-12-26.json.gz']
        ctx.close()
srv.terminate()
