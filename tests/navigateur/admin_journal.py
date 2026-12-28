from commun import *
import subprocess,time,json,re
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['python3','-m','http.server','8807','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
STUB="""window.netlifyIdentity=(function(){const h={};let u={email:'admin@labo.fr',jwt:async()=>'tok'};return {on:(e,f)=>{h[e]=f},init:()=>{setTimeout(()=>h.init&&h.init(window.__loggedout?null:u),10)},open:()=>{window.__opened=true},close:()=>{},logout:()=>{},currentUser:()=>u}})();"""
axe=AXE
EV=[{'key':'ev/%013d-%04x'%(i,i),'at':'2026-12-26T1%d:00:00.000Z'%(i%10),'by':'alice@x.fr' if i%2 else 'bob@x.fr','action':['status','ignore','restore','backup'][i%4],'target':'ABCD%04d'%i,'label':'Titre <b>%d</b>'%i if i%4==0 else ('=cmd|calc' if i==1 else ''),'detail':'hal_done : no → yes' if i%4==0 else ''} for i in range(130)]
calls=[]; mode={'m':'ok'}; ext=[]
ok=lambda c,m:print(('OK  ' if c else 'FAIL'),m)
with sync_playwright() as p:
    b=p.chromium.launch()
    def page(w=1280,init=None):
        ctx=b.new_context(viewport={'width':w,'height':900},accept_downloads=True); pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        if init: pg.add_init_script(init)
        def route(r):
            u=r.request.url
            if 'identity.netlify.com' in u: return r.fulfill(body=STUB,content_type='application/javascript')
            if not u.startswith('http://localhost:8807'): ext.append(u); return r.abort()
            if '/.netlify/functions/admin-journal' in u:
                calls.append(u)
                if mode['m']=='401': return r.fulfill(status=401,json={'message':'Connexion requise ou session expirée : reconnectez-vous.'})
                if mode['m']=='503': return r.fulfill(status=503,json={'message':"Le journal n'est pas disponible pour le moment."})
                q=dict(x.split('=') for x in u.split('?')[1].split('&'))
                after=q.get('after'); lim=int(q['limit']); pool=[e for e in EV if (not q.get('action') or e['action']==q['action'])]
                if after: pool=[e for e in pool if e['key']>after.replace('%2F','/')]
                out=pool[:lim]; nxt=out[-1]['key'] if len(pool)>lim else None
                return r.fulfill(json={'events':out,'next':nxt})
            return r.continue_()
        pg.route('**/*',route); return pg,errs
    pg,errs=page(); pg.goto('http://localhost:8807/admin-journal.html'); pg.wait_for_selector('#rows td.when'); pg.wait_for_timeout(300)
    ok(len(calls)==1,'un appel au chargement'); ok(pg.locator('#rows tr').count()==100,'100 lignes'); ok(pg.is_visible('#more'),'bouton suite')
    ok(pg.evaluate("document.querySelector('meta[name=robots]').content.includes('noindex')"),'noindex')
    t=pg.inner_text('#rows'); ok('<b>0</b>' in t and pg.locator('#rows b').count()==0,'titres échappés (pas de HTML injecté)')
    pg.click('#more'); pg.wait_for_timeout(300); ok(pg.locator('#rows tr').count()==130 and not pg.is_visible('#more'),'suite: 130, plus de bouton')
    ok('Fin du journal' in pg.inner_text('#info'),'fin du journal')
    pg.select_option('#fAction','backup'); pg.click('#apply'); pg.wait_for_timeout(300); ok('action=backup' in calls[-1] and pg.locator('#rows tr').count()==32,'filtre action envoyé: %d'%pg.locator('#rows tr').count())
    pg.select_option('#fAction',''); pg.fill('#fWho','alice'); pg.press('#fWho','Enter'); pg.wait_for_timeout(300); ok('who=alice' in calls[-1],'filtre personne (Entrée)')
    pg.fill('#fWho',''); pg.fill('#fFrom','2026-12-01'); pg.fill('#fTo','2026-12-31'); pg.click('#apply'); pg.wait_for_timeout(300); ok('from=2026-12-01' in calls[-1] and 'to=2026-12-31' in calls[-1],'dates envoyées')
    pg.fill('#fFrom',''); pg.fill('#fTo',''); pg.click('#apply'); pg.wait_for_timeout(300)
    with pg.expect_download() as dl: pg.click('#csv')
    d=dl.value; path=d.path(); txt=open(path,encoding='utf-8-sig',newline='').read(); ok(d.suggested_filename.startswith('journal-actions-') and d.suggested_filename.endswith('.csv'),'nom du CSV '+d.suggested_filename)
    L=txt.strip().split('\r\n'); ok(len(L)==131 and L[0].startswith('"Date et heure";"Personne"'),'CSV: 130 lignes + en-tête (%d)'%len(L))
    ok("\"'=cmd|calc\"" in txt and '"=cmd|calc"' not in txt,'CSV: formule neutralisée')
    ok(ext==[],'aucune requête externe '+str(ext)); ok(errs==[],'pas d erreur JS '+str(errs))
    pg.evaluate(axe); print('axe',pg.evaluate("axe.run().then(r=>r.violations.map(v=>v.id+':'+v.nodes.length))"))
    mode['m']='503'; pg.click('#apply'); pg.wait_for_timeout(300); ok("n'est pas disponible" in pg.inner_text('#msg'),'503 en français')
    mode['m']='401'; pg.click('#apply'); pg.wait_for_timeout(300); ok('reconnectez' in pg.inner_text('#msg') and pg.evaluate('!!window.__opened'),'401: message + connexion rouverte'); pg.close()
    mode['m']='ok'; pg,errs=page(375); pg.goto('http://localhost:8807/admin-journal.html'); pg.wait_for_selector('#rows td.when'); ok(pg.evaluate('document.documentElement.scrollWidth')<=376,'mobile sans débordement %d'%pg.evaluate('document.documentElement.scrollWidth')); pg.close()
    n=len(calls); pg,errs=page(init="window.__loggedout=true"); pg.goto('http://localhost:8807/admin-journal.html'); pg.wait_for_timeout(500); ok(pg.is_visible('#gate') and not pg.is_visible('#app') and len(calls)==n,'déconnecté: panneau, aucun appel'); pg.close()
    pg,errs=page(); pg.goto('http://localhost:8807/admin.html'); pg.wait_for_timeout(400); ok(pg.locator('a.navbtn[href="/admin-journal.html"]').count()==1,'lien depuis admin'); pg.close()
    b.close()
srv.terminate()
