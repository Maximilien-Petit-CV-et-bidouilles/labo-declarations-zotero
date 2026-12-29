from commun import *
import subprocess,time,json
from playwright.sync_api import sync_playwright
P=8941; srv=subprocess.Popen(['python3','-m','http.server',str(P),'--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
STUB="""window.netlifyIdentity=(function(){const h={};let u={email:'admin@labo.fr',jwt:async()=>'tok'};return {on:(e,f)=>{h[e]=f},init:()=>{setTimeout(()=>h.init&&h.init(window.__loggedout?null:u),10)},open:()=>{window.__opened=true},close:()=>{},logout:()=>{},currentUser:()=>u}})();"""
res=[]
def chk(n,c,i=''): res.append(bool(c)); print('OK  ' if c else 'FAIL',n,'' if c else i)
def rec(n,lot,title,by='Marie Durand',**k):
    it={'itemType':'journalArticle','title':title,'creators':[{'creatorType':'author','firstName':'Marie','lastName':'Durand'}],'date':'2020','publicationTitle':'Revue A','volume':'3','issue':'1','pages':'2-9','DOI':'','ISSN':'','publisher':'','place':'','extra':'Declarant: X\n[DLAB]\nhal_create: yes\naxes: OCSO\n[/DLAB]'}; it.update(k)
    return {'id':f'1798440000000-{lot}-{n:03d}','at':'2026-12-28T09:00:00.000Z','from':'Import','by':by,'item':it}
def base(): return [rec(0,'aaaaaaaa','Planifier le potager en temps de crise'),rec(1,'aaaaaaaa','Un titre <img src=x onerror=window.XSS=1> entièrement nouveau'),rec(2,'aaaaaaaa','Une étude inédite sur les vergers municipaux',DOI='10.1000/xyz'),rec(0,'bbbbbbbb','Gouverner la serre collective autrement',by='Alix Fictif')]
def page(b,w=1280,items=None,init=None,file='admin-attente',mode=None):
    c=b.new_context(viewport={'width':w,'height':900}); pg=c.new_page(); pg.errs=[]; pg.posts=[]; pg.ext=[]; pg.mode=mode or {}; pg.items=base() if items is None else items; pg.no=[]; pg.state={'on':False,'at':'','by':''}; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
    if init: pg.add_init_script(init)
    def route(r):
        u=r.request.url
        if 'identity.netlify.com' in u: return r.fulfill(body=STUB,content_type='application/javascript')
        if f'localhost:{P}' not in u: pg.ext.append(u); return r.abort()
        if 'functions/admin-attente' in u:
            if pg.mode.get('st'): return r.fulfill(status=pg.mode['st'],json={'message':'Connexion requise ou session expirée : reconnectez-vous.' if pg.mode['st']==401 else 'Le stockage ne répond pas pour le moment : réessayez dans quelques instants.'})
            if 'count=1' in u: return r.fulfill(json={'pending':len(pg.items)})
            if r.request.method=='GET': return r.fulfill(json={'items':pg.items,'total':len(pg.items),'refused':pg.no,'state':pg.state})
            d=json.loads(r.request.post_data); pg.posts.append(d)
            if d['action']=='accept': return r.fulfill(json={'results':[{'id':x['id'],'ok':False,'error':'Refusée par Zotero : essai'} if pg.mode.get('bad')==x['id'] else {'id':x['id'],'ok':True,'essai':'cccccccc' in x['id']} for x in d['items']]})
            if d['action']=='refuse': return r.fulfill(json={'done':len(d['ids'])})
            if d['action']=='switch': return r.fulfill(json={'state':{'on':d['on'],'at':'2026-12-28T10:00:00.000Z','by':'admin@labo.fr'}})
            if d['action']=='essai': return r.fulfill(json={'items':[{**rec(i,'cccccccc',t,by='Camille Modèle'),'essai':True,'from':'Essai'} for i,t in enumerate(['Un premier essai inventé de toutes pièces','Un livre factice sur les carottes'])]})
            return r.fulfill(json={'items':[{**x,'id':x['id'][:14]+'dddddddd-000'} for x in base() if x['id'] in d['ids']]})
        if 'functions/public-suivi' in u: return r.fulfill(status=502,json={}) if pg.mode.get('nolib') else r.fulfill(json={'items':[{'key':'ZZZZZZZZ','title':'Planifier le potager en temps de crise','date':'2020-05','itemType':'journalArticle','zoteroUrl':'https://www.zotero.org/users/1/items/ZZZZZZZZ','doi':''}]})
        if 'functions/' in u: return r.fulfill(json={'items':[],'backups':[]})
        r.continue_()
    pg.route('**/*',route); pg.goto(f'http://localhost:{P}/{file}.html'); pg.wait_for_timeout(500); return pg
def ax(pg): pg.add_script_tag(content=AXE); return pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+" "+v.nodes[0].target))')
fits=lambda pg:pg.evaluate('document.documentElement.scrollWidth<=innerWidth')
try:
  with sync_playwright() as p:
    b=p.chromium.launch(); pg=page(b); L=lambda t:pg.locator('.lot',has_text=t).first; R=lambda t:pg.locator('.lot li',has_text=t).first; msg=lambda:pg.inner_text('#msg').replace('\u00a0',' ')
    chk('deux envois, quatre notices',pg.locator('.lot').count()==2 and pg.locator('.lot li').count()==4 and '4 notices en attente' in pg.inner_text('#info').replace('\u00a0',' '),pg.inner_text('#info')); chk('titres inertes',pg.evaluate('window.XSS') is None and pg.locator('.lot img').count()==0)
    t=R('Planifier').inner_text(); chk('doublon signalé, lien, non coché','Doublon' in t and 'Déjà dans Zotero' in t and not R('Planifier').locator('input').is_checked() and R('Planifier').locator('a[href*=ZZZZZZZZ]').count()==1,t); chk('nouvelles cochées',R('vergers').locator('input').is_checked()); chk('demandes affichées','dépôt HAL demandé' in t and 'OCSO' in t,t)
    chk('bouton compté','Accepter 2 notices' in L('Marie Durand').inner_text().replace('\u00a0',' ') or 'ACCEPTER 2 NOTICES' in L('Marie Durand').inner_text().replace('\u00a0',' '),L('Marie Durand').inner_text()); v=ax(pg); chk('axe',v==[],v); pg.screenshot(path=OUT+'att1.png',full_page=True)
    R('Planifier').locator('input').check(); chk('doublon annoncé sur le bouton','1 doublon possible' in pg.text_content('[data-accept]').replace('\u00a0',' ')); R('Planifier').locator('input').uncheck()
    t=pg.inner_text('#switch-box'); chk('interrupteur arrêté',"Salle d’attente arrêtée" in t and pg.inner_text('#switch')=='Allumer la salle d’attente',t); pg.click('#switch'); pg.wait_for_timeout(200); t=pg.inner_text('#switch-box'); chk('allumé',pg.posts[-1]=={'action':'switch','on':True} and 'Salle d’attente allumée (admin@labo.fr' in t and pg.inner_text('#switch')=='Arrêter la salle d’attente',t); pg.click('#refresh'); pg.wait_for_timeout(200); chk('réglage récent gardé si le stockage tarde','allumée' in pg.inner_text('#switch-title')); v=ax(pg); chk('axe allumé',v==[],v); pg.screenshot(path=OUT+'att-on.png')
    # corriger, puis accepter
    R('vergers').locator('[data-edit]').click(); chk('formulaire et focus',pg.evaluate("document.activeElement.id")=='e-title' and pg.input_value('#e-creators')=='Durand, Marie'); v=ax(pg); chk('axe formulaire',v==[],v); pg.fill('#e-title',''); pg.press('#e-title','Enter'); chk('titre vide refusé','titre est obligatoire' in msg() and pg.locator('.form').count()==1)
    pg.fill('#e-title','Une étude inédite sur les vergers communaux'); pg.fill('#e-creators','Durand, Marie ; Fictif, Alix'); pg.click('[data-save]'); chk('corrigée','Corrigée' in R('communaux').inner_text() and pg.evaluate("document.activeElement.dataset.edit")==rec(2,'aaaaaaaa','')['id'])
    L('Marie Durand').locator('[data-accept]').click(); pg.wait_for_timeout(300); d=pg.posts[-1]; chk('envoi',[x['id'][-3:] for x in d['items']]==['001','002'] and d['items'][1]['edit']=={'title':'Une étude inédite sur les vergers communaux','creators':[{'lastName':'Durand','firstName':'Marie'},{'lastName':'Fictif','firstName':'Alix'}]} and 'edit' not in d['items'][0],d); chk('retirées','2 notices ajoutées à Zotero' in msg() and pg.locator('.lot li').count()==2,msg())
    pg.click('#refresh'); pg.wait_for_timeout(300); chk('stockage en retard : pas de retour',pg.locator('.lot li').count()==2 and '2 notices en attente' in pg.inner_text('#info').replace('\u00a0',' '),pg.inner_text('#info'))
    # refuser, rétablir
    pg.locator('[data-reason]').first.fill('déjà connue'); R('Planifier').locator('input').check(); L('Marie Durand').locator('[data-refuse]').click(); pg.wait_for_timeout(300); chk('refus',pg.posts[-1]['action']=='refuse' and pg.posts[-1]['reason']=='déjà connue' and pg.locator('.lot').count()==1 and pg.is_visible('#refused'),pg.posts[-1]); pg.click('#refused summary'); chk('motif affiché','déjà connue' in pg.inner_text('#refused')); v=ax(pg); chk('axe refusées',v==[],v)
    pg.click('[data-restore]'); pg.wait_for_timeout(300); chk('remise en attente',pg.locator('.lot li',has_text='Planifier').count()==1 and pg.is_hidden('#refused'),msg())
    # essai
    pg.click('#essai'); pg.wait_for_timeout(300); chk('essai',L('Camille Modèle').locator('li').count()==2 and 'jamais ajouté' in L('Camille Modèle').inner_text().lower()); pg.click('#refresh'); pg.wait_for_timeout(300); chk('essai gardé si le stockage tarde',L('Camille Modèle').locator('li').count()==2); L('Camille Modèle').locator('[data-accept]').click(); pg.wait_for_timeout(300); chk('essai accepté','sans rien écrire dans Zotero' in msg(),msg()); chk('JS',pg.errs==[],pg.errs); chk('rien d’extérieur',pg.ext==[],pg.ext)
    # erreurs
    bad=rec(1,'aaaaaaaa','')['id']; pg=page(b,mode={'bad':bad}); L('Marie Durand').locator('[data-accept]').click(); pg.wait_for_timeout(300); chk('refus de Zotero expliqué','1 notice reste en attente' in msg() and 'Refusée par Zotero' in pg.inner_text('.lot .err'),msg())
    pg.mode['st']=502; pg.click('#refresh'); pg.wait_for_timeout(300); chk('panne : message, liste gardée','ne répond pas' in msg() and pg.locator('.lot li').count()==3,msg()); pg.mode['st']=401; pg.click('#refresh'); pg.wait_for_timeout(300); chk('session expirée',pg.evaluate('!!window.__opened') and pg.is_enabled('#refresh'))
    pg=page(b,mode={'nolib':True}); chk('Zotero illisible : prévenu','doublons ne sont pas vérifiés' in pg.inner_text('#info')); pg=page(b,items=[]); chk('vide','Aucun envoi en attente' in pg.inner_text('#lots')); v=ax(pg); chk('axe vide',v==[],v); pg=page(b,init='window.__loggedout=true'); chk('déconnecté',pg.is_visible('#gate') and pg.is_hidden('#app'))
    pg=page(b,items=[rec(i,'aaaaaaaa',f'Notice {i} consacrée au sujet numéro {i*7}') for i in range(23)]); pg.locator('[data-all]').click() if 'Tout cocher' in pg.text_content('[data-all]') else None; pg.locator('[data-accept]').click(); pg.wait_for_timeout(600); chk('paquets de 10',[len(x['items']) for x in pg.posts]==[10,10,3] and pg.locator('.lot').count()==0,[len(x['items']) for x in pg.posts])
    # notice abîmée ou trafiquée : la page s'affiche, le texte ajouté se lit, la notice peut être refusée
    odd=rec(0,'eeeeeeee','Notice au DOI abîmé',DOI='10.BAD',extra='Declarant: X\nImport: CV\n[DLAB]\nhal_create: yes\n[/DLAB]\ntex.x-country: FR\nTexte <b>glissé</b> ici'); broken=rec(1,'eeeeeeee','Notice sans auteurs',creators=5); odd['by']=broken['by']='Sacha Imaginaire'
    pg=page(b,items=[odd,broken]+base(),init="const p=JSON.parse;Response.prototype.json=async function(){return p((await this.text()).replaceAll('10.BAD','10.\\\\ud800'))}"); chk('DOI abîmé : page affichée',pg.locator('.lot').count()==3 and '6 notices en attente' in pg.inner_text('#info').replace('\u00a0',' ') and R('DOI abîmé').locator('a[href*="doi.org"]').count()==0,pg.inner_text('#info'))
    chk('texte ajouté montré, seul',R('DOI abîmé').inner_text().replace('\u00a0',' ').count('Notes : Texte <b>glissé</b> ici')==1 and 'Import' not in R('DOI abîmé').inner_text() and 'Notes' not in R('vergers').inner_text(),R('DOI abîmé').inner_text()); chk('notice illisible : refusable','Notice illisible' in L('Sacha Imaginaire').inner_text()); chk('JS abîmée',pg.errs==[],pg.errs); v=ax(pg); chk('axe abîmée',v==[],v); pg.screenshot(path=OUT+'att-abimee.png',full_page=True)
    for w in (375,320):
        pg=page(b,w); chk(f'{w}',fits(pg)); pg.screenshot(path=OUT+f'att{w}.png',full_page=True); R('vergers').locator('[data-edit]').click(); chk(f'{w} formulaire',fits(pg)); v=ax(pg); chk(f'axe {w}',v==[],v)
    pg=page(b,file='admin'); chk('compteur dans l’Admin',pg.inner_text('#waiting').lower()=='envois à valider (4)',pg.inner_text('#waiting')); chk('JS admin',pg.errs==[],pg.errs); pg.screenshot(path=OUT+'att-admin.png')
    b.close()
finally: srv.terminate()
print('TOTAL',sum(res),'/',len(res))
