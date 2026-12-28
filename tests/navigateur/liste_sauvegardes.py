from commun import *
import subprocess,time
from playwright.sync_api import sync_playwright
S=subprocess.Popen(['python3','-m','http.server','8871','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
WID="window.netlifyIdentity=(function(){const h={},u={email:'a@b.fr',jwt:async()=>'t'};return{on(e,f){h[e]=f},init(){h.init(u);h.login(u);h.login(u)},open(){},close(){},logout(){},currentUser(){return u}}})();"
n=[0]
try:
  with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    def route(r):
        u=r.request.url
        if 'identity.netlify' in u: return r.fulfill(content_type='application/javascript',body=WID)
        if 'admin-backup' in u: n[0]+=1; return r.fulfill(json={'backups':['zotero-2026-12-27.json.gz'],'health':{'state':'ok','latest':'2026-12-27'}})
        if 'admin-items' in u: return r.fulfill(json={'items':[],'complete':True})
        if 'localhost' not in u: return r.abort()
        r.continue_()
    pg.route('**/*',route); pg.goto('http://localhost:8871/admin.html'); pg.wait_for_timeout(1200)
    print('OK  ' if n[0]==1 and '27/12/2026' in pg.inner_text('#autoBackups').replace('27 décembre 2026','27/12/2026') and not errs else 'FAIL','liste demandée une seule fois et affichée',n[0],pg.inner_text('#autoBackups'),errs)
finally: S.terminate()
