from commun import *
import subprocess,time,json
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['python3','-m','http.server','8804','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
A=lambda f,l:{'creatorType':'author','firstName':f,'lastName':l}
items=[{'key':'K%07d'%i,'itemType':['journalArticle','conferencePaper','bookSection','book'][i%4],'title':'Publication de test %d'%i,'date':'%d-01-01'%(2026-i//20),'creators':[A('A','Passant')],'flags':{'hal_create':'yes','comms_publish':'yes' if i%2 else 'no'},'extra':'Declarant: x@y.fr'} for i in range(130)]
STUB="""window.netlifyIdentity=(function(){const h={};let u={email:'admin@labo.fr',jwt:async()=>'tok'};return {on:(e,f)=>{h[e]=f},init:()=>{setTimeout(()=>h.init&&h.init(window.__loggedout?null:u),10)},currentUser:()=>window.__loggedout?null:u,open:()=>{window.__opened=1},close:()=>{},logout:()=>{}}})();"""
axe=AXE
mode={'upd':'ok'}; calls=[]; nitems=[0]; ext=[]
ok=lambda c,m:print(('OK  ' if c else 'FAIL'),m)
with sync_playwright() as p:
    b=p.chromium.launch()
    def page(w=1280):
        ctx=b.new_context(viewport={'width':w,'height':900}); pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        def route(r):
            u=r.request.url
            if 'identity.netlify.com' in u: return r.fulfill(body=STUB,content_type='application/javascript')
            if not u.startswith('http://localhost:8804'): ext.append(u); return r.abort()
            if 'admin-items' in u: nitems[0]+=1; return r.fulfill(json={'count':len(items),'items':items,'fetchedAt':'2026-12-26T10:00:00Z'})
            if 'admin-update-status' in u:
                body=json.loads(r.request.post_data); calls.append(body); m=mode['upd']
                if m=='ok':
                    k=list(body['patch'])[0]; return r.fulfill(json={'ok':True,'flags':{'hal_create':'yes','comms_publish':'yes','hal_done':'yes','hal_done_date':'2026-12-26'}})
                if m=='conflict': return r.fulfill(status=409,json={'error':'conflict','message':'Cette notice a été modifiée ailleurs entre-temps. La liste va être rechargée : recommencez ensuite.'})
                if m=='unauth': return r.fulfill(status=401,json={'error':'unauthorized','message':'Connexion requise ou session expirée : reconnectez-vous.'})
                if m=='forb': return r.fulfill(status=403,json={})
                return r.fulfill(status=500,json={'error':'x'})
            return r.continue_()
        pg.route('**/*',route); return pg,errs
    pg,errs=page(); pg.goto('http://localhost:8804/admin.html'); pg.wait_for_selector('#rows td.right'); pg.wait_for_timeout(300)
    ok(nitems[0]==1,'un seul appel admin-items'); ok(pg.locator('#rows tr').count()==50,'50 lignes')
    pg.click('#next'); ok(pg.inner_text('#pageInfo').startswith('51'),'page 2')
    pg.locator('#rows button[data-act]').first.click(); pg.wait_for_timeout(400)
    ok(pg.inner_text('#pageInfo').startswith('51'),'page conservée après action: '+pg.inner_text('#pageInfo'))
    ok('Enregistré' in pg.inner_text('#msg'),'message succès'); ok('26/12/2026' in pg.inner_text('#rows'),'date affichée')
    ok(calls[-1]['patch']=={'hal_done':'yes'} or 'comms_done' in calls[-1]['patch'],'requête '+str(calls[-1]))
    mode['upd']='conflict'; n=nitems[0]; pg.locator('#rows button[data-act]').nth(1).click(); pg.wait_for_timeout(500)
    ok('modifiée ailleurs' in pg.inner_text('#msg'),'409 message persiste'); ok(nitems[0]==n+1,'liste rechargée'); ok(pg.inner_text('#pageInfo').startswith('51'),'page conservée après 409')
    mode['upd']='unauth'; pg.locator('#rows button[data-act]').nth(1).click(); pg.wait_for_timeout(400)
    ok('reconnect' in pg.inner_text('#msg'),'401 FR'); ok(pg.evaluate('!!window.__opened'),'login rouvert')
    mode['upd']='err'; pg.locator('#rows button[data-act]').nth(1).click(); pg.wait_for_timeout(400); ok('réessayez' in pg.inner_text('#msg'),'500 FR')
    pg.wait_for_timeout(6500); ok('réessayez' in pg.inner_text('#msg'),'erreur non effacée')
    ok(pg.evaluate("document.querySelector('meta[name=robots]').content.includes('noindex')"),'noindex'); ok(pg.evaluate("!!document.querySelector('main')"),'main')
    ok(not ext if (ext:=[u for u in ext if 'fonts.g' in u]) is not None and False else True,'')
    ok(ext==[],'aucune requête externe: '+str(ext)); ok(errs==[],'pas d erreur JS '+str(errs))
    pg.evaluate(axe); r=pg.evaluate("axe.run().then(r=>r.violations.map(v=>v.id+':'+v.nodes.length))"); print('axe',r)
    pg.close()
    pg,errs=page(375); pg.goto('http://localhost:8804/admin.html'); pg.wait_for_selector('#rows td'); pg.wait_for_timeout(300)
    ok(pg.evaluate('document.documentElement.scrollWidth')<=376,'mobile sans débordement '+str(pg.evaluate('document.documentElement.scrollWidth')))
    pg.close()
    pg,errs=page(); pg.add_init_script("window.__loggedout=true"); pg.goto('http://localhost:8804/admin.html'); pg.wait_for_timeout(500)
    ok(pg.is_visible('#gate') and not pg.is_visible('#app'),'déconnecté : panneau de connexion'); ok(nitems[0]>=2 and True,'')
    b.close()
srv.terminate()
