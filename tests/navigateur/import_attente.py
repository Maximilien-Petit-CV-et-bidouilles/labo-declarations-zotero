from commun import *
import subprocess,time,json
from playwright.sync_api import sync_playwright
P=8942; srv=subprocess.Popen(['python3','-m','http.server',str(P),'--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
# module de connexion simulé : __jwt = 'ok' | 'ko' ; open() connecte aussitôt
STUB="""window.netlifyIdentity=(function(){const h={};const mk=()=>({email:'admin@labo.fr',jwt:async()=>{if(window.__jwt==='ko')throw new Error('expiré');return 'tok'}});let u=window.__nouser?null:mk();return {on:(e,f)=>{h[e]=f},init:()=>{setTimeout(()=>h.init&&h.init(u),10)},open:()=>{window.__opened=true;setTimeout(()=>{window.__jwt='ok';u=mk();h.login&&h.login(u)},50)},close:()=>{},logout:()=>{},currentUser:()=>u}})();"""
CSV='type;titre;auteurs;annee;revue\n'+'\n'.join(f'article;Notice {i} consacrée au sujet numéro {i*7};Durand, Marie;2020;Revue A' for i in range(25))
res=[]
def chk(n,c,i=''): res.append(bool(c)); print('OK  ' if c else 'FAIL',n,'' if c else i)
def page(b,on=False,admin=False,w=1280,init='',refuse=None,widget=True,queued=False,lost=0):
    c=b.new_context(viewport={'width':w,'height':900}); pg=c.new_page(); pg.errs=[]; pg.sent=[]; pg.ext=[]; pg.suivi=[]; pg.refuse=refuse; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
    if admin: pg.add_init_script("localStorage.setItem('gotrue.user','{}')")
    if init: pg.add_init_script(init)
    def route(r):
        u=r.request.url
        if 'identity.netlify.com' in u: pg.ext.append(u); return r.fulfill(body=STUB,content_type='application/javascript') if widget else r.abort()
        if f'localhost:{P}' not in u: pg.ext.append(u); return r.abort()
        if 'attente-etat' in u: return r.fulfill(json={'on':on})
        if 'check-doublon' in u: d=json.loads(r.request.post_data)['items']; pg.asked=d; return r.fulfill(json={'waiting':[x['title'].startswith('Notice 3 ') for x in d]} if queued else {'waiting':[False]*len(d)})
        if 'public-suivi' in u: pg.suivi.append(u); return r.fulfill(json={'items':[]})
        if 'zotero-import-items' in u:
            d=json.loads(r.request.post_data); a=r.request.headers.get('authorization',''); pg.sent.append((a,d))
            if a and pg.refuse: return r.fulfill(status=pg.refuse,json={'error':'x','message':'Votre compte n’est pas autorisé à utiliser le back-office.'})
            if lost and len(pg.sent)==lost: return r.fulfill(status=502,body='{"errorMessage":"Task timed out after 10.00 seconds"}')
            wait=on and not a; return r.fulfill(json={'results':[{'ok':True,'waiting':True} if wait else {'ok':True,'key':'K','url':'https://www.zotero.org/users/1/items/K'} for _ in d['items']]})
        if 'functions/' in u: return r.fulfill(json={})
        r.continue_()
    pg.route('**/*',route); pg.goto(f'http://localhost:{P}/import.html'); pg.wait_for_timeout(500); pg.set_input_files('#file',{'name':'t.csv','mimeType':'text/csv','buffer':CSV.encode()}); pg.wait_for_timeout(500)
    pg.select_option('#declarant',index=1); pg.select_option('#optHal','no'); pg.select_option('#optComms','no'); return pg
def ax(pg): pg.add_script_tag(content=AXE); return pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+" "+v.nodes[0].target))')
def go(pg): pg.click('#go'); pg.wait_for_selector('#card-report:not([hidden])',timeout=8000); pg.wait_for_timeout(200)
T=lambda pg,s:' '.join(pg.inner_text(s).split())
try:
  with sync_playwright() as p:
    b=p.chromium.launch()
    # 1. visiteur, salle arrêtée : comme avant
    pg=page(b); chk('arrêtée : pas de bandeau',pg.is_hidden('#session-bar')); chk('arrêtée : bouton',pg.text_content('#go')=='Importer 25 notices',pg.text_content('#go')); go(pg); chk('arrêtée : créées','Créées 25' in T(pg,'#rep-chips') and 'créée(s) dans Zotero' in T(pg,'#go-status') and all(a=='' for a,_ in pg.sent),T(pg,'#rep-chips')); chk('visiteur : rien d’extérieur',pg.ext==[],pg.ext)
    # 2. visiteur, salle allumée
    pg=page(b,on=True); chk('allumée : annoncé','relues par le laboratoire' in T(pg,'#session-bar') and pg.text_content('#go')=='Envoyer 25 notices' and pg.text_content('#h-go')=='Envoyer au laboratoire',(T(pg,'#session-bar'),pg.text_content('#go'))); v=ax(pg); chk('axe',v==[],v); pg.screenshot(path=OUT+'ia1.png'); go(pg)
    chk('allumée : envoyées','Envoyées pour validation 25' in T(pg,'#rep-chips') and 'Créées' not in T(pg,'#rep-chips') and '25 notices envoyées au laboratoire pour validation' in T(pg,'#go-status') and 'Voir dans Zotero' not in T(pg,'#rep-rows'),T(pg,'#go-status')); chk('un seul envoi, deux paquets',[d['start'] for _,d in pg.sent]==[0,20] and len({d['lot'] for _,d in pg.sent})==1,[(d.get('lot'),d.get('start')) for _,d in pg.sent]); chk('aperçu','Envoyée au laboratoire pour validation' in T(pg,'#rows')); chk('visiteur : rien d’extérieur (2)',pg.ext==[],pg.ext); v=ax(pg); chk('axe rapport',v==[],v); chk('JS',pg.errs==[],pg.errs)
    # 3. administrateur connecté : direct dans les deux cas
    pg=page(b,on=True,admin=True); chk('connecté : annoncé','Connecté : admin@labo.fr' in T(pg,'#session-bar') and pg.text_content('#go')=='Importer 25 notices',T(pg,'#session-bar')); v=ax(pg); chk('axe connecté',v==[],v); go(pg); chk('connecté : direct','Créées 25' in T(pg,'#rep-chips') and all(a=='Bearer tok' for a,_ in pg.sent))
    # 4. session expirée pendant l'envoi : trois réponses
    pg=page(b,on=True,admin=True,init="window.__jwt='ko'"); pg.click('#go'); pg.wait_for_selector('#session-ask:not([hidden])'); chk('expirée : rien n’est parti',pg.sent==[] and 'a expiré' in T(pg,'#session-ask') and '25 notices attendent' in T(pg,'#session-ask') and pg.evaluate("document.activeElement.closest('#session-ask')!=null"),T(pg,'#session-ask')); v=ax(pg); chk('axe question',v==[],v); pg.screenshot(path=OUT+'ia2.png')
    pg.click('#session-ask button:has-text("Me reconnecter")'); pg.wait_for_selector('#card-report:not([hidden])'); chk('reconnecté : direct','Créées 25' in T(pg,'#rep-chips') and pg.is_hidden('#session-ask') and 'Connecté' in T(pg,'#session-bar'),T(pg,'#rep-chips'))
    pg=page(b,on=True,admin=True,refuse=401); pg.click('#go'); pg.wait_for_selector('#session-ask:not([hidden])'); pg.click('#session-ask button:has-text("Envoyer en salle")'); pg.wait_for_selector('#card-report:not([hidden])'); chk('envoyé en attente','Envoyées pour validation 25' in T(pg,'#rep-chips') and pg.sent[-1][0]=='' and pg.text_content('#go')=='Envoyer',T(pg,'#rep-chips'))
    pg=page(b,on=True,admin=True,refuse=403); pg.click('#go'); pg.wait_for_selector('#session-ask:not([hidden])'); chk('compte non autorisé','pas autorisé' in T(pg,'#session-ask')); pg.click('#session-ask button:has-text("Arrêter")'); pg.wait_for_selector('#card-report:not([hidden])'); chk('arrêté : rien perdu','Échecs 25' in T(pg,'#rep-chips') and 'envoi arrêté' in T(pg,'#rep-rows') and pg.is_visible('#rep-retry'),T(pg,'#rep-chips')); chk('JS 2',pg.errs==[],pg.errs)
    # 5. connexion oubliée ou module bloqué : la page marche, et le dit
    pg=page(b,on=True,admin=True,init='window.__nouser=true'); chk('session perdue','n’a pas pu être vérifiée' in T(pg,'#session-bar') and pg.text_content('#go')=='Envoyer 25 notices',T(pg,'#session-bar')); pg.click('#session-bar button'); pg.wait_for_timeout(300); chk('reconnexion depuis le bandeau','Connecté' in T(pg,'#session-bar') and pg.text_content('#go')=='Importer 25 notices')
    pg=page(b,on=True,admin=True,widget=False); chk('module bloqué','n’a pas pu être vérifiée' in T(pg,'#session-bar')); go(pg); chk('module bloqué : en attente','Envoyées pour validation 25' in T(pg,'#rep-chips'))
    # réponse perdue (502 de l'hébergeur) sur le second paquet, puis « Réessayer les échecs » : mêmes repères, donc aucune notice en double
    pg=page(b,lost=2); go(pg); chk('réponse perdue : dit clairement','Échecs 5' in T(pg,'#rep-chips') and 'pas répondu à temps' in T(pg,'#rep-rows') and 'errorMessage' not in T(pg,'#rep-rows'),T(pg,'#rep-chips')); one=pg.sent[1][1]; pg.click('#rep-retry'); pg.wait_for_timeout(900); two=pg.sent[-1][1]
    chk('nouvel essai : mêmes repères',len(pg.sent)==3 and one['uids']==two['uids'] and one['ranks']==two['ranks']==[20,21,22,23,24] and one['lot']==two['lot'] and len({u for _,d in pg.sent for u in d['uids']})==25,two); chk('nouvel essai : réussi','Créées 5' in T(pg,'#rep-chips') and 'Échecs 0' in T(pg,'#rep-chips'),T(pg,'#rep-chips'))
    pg.set_input_files('#file',{'name':'t.csv','mimeType':'text/csv','buffer':CSV.encode()}); pg.wait_for_timeout(500); chk('fichier rechargé : Zotero relu sans la copie d’une minute','frais=' in pg.suivi[-1] and 'frais=' not in pg.suivi[0],pg.suivi); chk('JS 3',pg.errs==[],pg.errs)
    # 6. déjà en salle d'attente
    pg=page(b,on=True,queued=True); r=pg.locator('#rows tr',has_text='Notice 3 '); chk('déjà en attente : non cochée','en attente de validation' in r.inner_text() and not r.locator('input').is_checked() and pg.text_content('#go')=='Envoyer 24 notices' and len(pg.asked)==25,r.inner_text())
    for w in (375,320):
        pg=page(b,on=True,admin=True,w=w,refuse=401); pg.click('#go'); pg.wait_for_selector('#session-ask:not([hidden])'); pg.wait_for_timeout(500); chk(f'{w}',pg.evaluate('document.documentElement.scrollWidth<=innerWidth')); v=ax(pg); chk(f'axe {w}',v==[],v); pg.screenshot(path=OUT+f'ia{w}.png')
    b.close()
finally: srv.terminate()
print('TOTAL',sum(res),'/',len(res))
