from commun import *
src=open(ICI+'/import_attente.py',encoding='utf-8').read()
exec(src[src.index('import subprocess'):src.index('CSV=')].replace('P=8942','P=8943'))
res=[]
def chk(n,c,i=''): res.append(bool(c)); print('OK  ' if c else 'FAIL',n,'' if c else i)
def page(b,form,on=False,admin=False,w=1280,init='',refuse=None,dup=None,net=0):
    c=b.new_context(viewport={'width':w,'height':900}); pg=c.new_page(); pg.errs=[]; pg.sent=[]; pg.ext=[]; pg.net=net; pg.refuse=refuse; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
    if admin: pg.add_init_script("localStorage.setItem('gotrue.user','{}')")
    if init: pg.add_init_script(init)
    def route(r):
        u=r.request.url
        if 'identity.netlify.com' in u: pg.ext.append(u); return r.fulfill(body=STUB,content_type='application/javascript')
        if f'localhost:{P}' not in u: pg.ext.append(u); return r.abort()
        if 'attente-etat' in u: return r.fulfill(json={'on':on})
        if 'check-doublon' in u: return r.fulfill(json={'items':dup or []})
        if 'hal-check' in u: return r.fulfill(json={'matches':{}})
        if 'zotero-create-item' in u:
            d=json.loads(r.request.post_data); a=r.request.headers.get('authorization',''); pg.sent.append((a,d))
            if pg.net: pg.net-=1; return r.abort()
            if a and pg.refuse: return r.fulfill(status=pg.refuse,json={'message':'Votre compte n’est pas autorisé à utiliser le back-office.'})
            return r.fulfill(json={'ok':True,'waiting':True} if on and not a else {'ok':True,'key':'K','url':'https://www.zotero.org/users/1/items/K'})
        if 'functions/' in u: return r.fulfill(json={'items':[]})
        r.continue_()
    pg.route('**/*',route); pg.goto(f'http://localhost:{P}/{form}.html'); pg.wait_for_timeout(600)
    pg.fill('[name=title]','Planifier le potager collectif en temps de crise'); pg.fill('#authors-list input[placeholder="Nom *"]','Durand'); pg.fill('#authors-list input[placeholder="Prénom"]','Marie'); pg.select_option('#declarant',index=1); pg.select_option('[name=optHal]','no'); pg.select_option('[name=optComms]','no'); pg.select_option('[name=language]','fr')
    if form=='publication': pg.select_option('[name=pubType]','book'); pg.fill('[name=date]','2024'); pg.fill('[name=publisher]','Presses imaginaires'); pg.fill('[name=place]','Paris')
    else:
        pg.fill('[name=conferenceName]','Colloque inventé'); pg.fill('[name=city]','Lyon'); pg.select_option('[name=country]','FR'); pg.fill('[name=startDate]','2026-05-04')
        for n in ('audience','peer','invited','proceedings'): pg.select_option(f'[name={n}]',index=1)
    return pg
def ax(pg): pg.add_script_tag(content=AXE); return pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+" "+v.nodes[0].target))')
T=lambda pg,s:' '.join(pg.inner_text(s).split())
send=lambda pg:pg.click('form button[type=submit]')
done=lambda pg:(pg.wait_for_selector('#done:not([hidden])',timeout=8000),T(pg,'#done'))[1]
ask=lambda pg:pg.wait_for_selector('#session-ask:not([hidden])',timeout=8000)
try:
  with sync_playwright() as p:
    b=p.chromium.launch()
    for f in ('publication','conference'):
        pg=page(b,f); chk(f+' arrêtée : comme avant',pg.is_hidden('#session-bar') and pg.text_content('form button[type=submit]')=='Soumettre vers Zotero'); send(pg); t=done(pg); chk(f+' arrêtée : créée','enregistrée dans la base Zotero' in t and pg.is_visible('#done-link') and pg.sent[0][0]=='',t); chk(f+' visiteur : aucun service de connexion',not any('identity' in x for x in pg.ext),pg.ext)
        pg=page(b,f,on=True); chk(f+' allumée : annoncé','relues par le laboratoire' in T(pg,'#session-bar') and pg.text_content('form button[type=submit]')=='Envoyer au laboratoire',T(pg,'#session-bar')); v=ax(pg); chk(f+' axe',v==[],v); pg.screenshot(path=OUT+f'fa-{f}.png'); send(pg); t=done(pg); chk(f+' allumée : à relire','relue par le laboratoire' in t and 'enregistrée' not in t and pg.is_hidden('#done-link'),t); v=ax(pg); chk(f+' axe envoyé',v==[],v)
        pg.click('#done-new'); chk(f+' nouvelle saisie',pg.is_visible('[name=title]') and pg.input_value('[name=title]')==''); chk(f+' JS',pg.errs==[],pg.errs)
        pg=page(b,f,on=True,admin=True); chk(f+' connecté : annoncé','directement dans Zotero' in T(pg,'#session-bar') and pg.text_content('form button[type=submit]')=='Soumettre vers Zotero'); send(pg); t=done(pg); chk(f+' connecté : direct','enregistrée dans la base Zotero' in t and pg.sent[0][0]=='Bearer tok',t)
        # connexion expirée : reconnexion, salle d'attente, arrêt
        pg=page(b,f,on=True,admin=True,init="window.__jwt='ko'"); send(pg); ask(pg); chk(f+' expirée : rien n’est parti',pg.sent==[] and T(pg,'#pub-status')=='' and 'saisie est conservée' in T(pg,'#session-ask'),T(pg,'#session-ask')); v=ax(pg); chk(f+' axe question',v==[],v); pg.screenshot(path=OUT+f'fa-{f}-q.png'); pg.click('#session-ask button:has-text("Me reconnecter")'); t=done(pg); chk(f+' reconnecté','enregistrée' in t and pg.sent[-1][0]=='Bearer tok',t)
        pg=page(b,f,on=True,admin=True,refuse=403); send(pg); ask(pg); chk(f+' compte non autorisé','pas autorisé' in T(pg,'#session-ask')); pg.click('#session-ask button:has-text("Envoyer en salle")'); t=done(pg); chk(f+' envoyée en attente','relue par le laboratoire' in t and pg.sent[-1][0]=='',t)
        pg=page(b,f,on=True,admin=True,refuse=401); send(pg); ask(pg); pg.click('#session-ask button:has-text("Arrêter")'); pg.wait_for_timeout(200); chk(f+' arrêt : saisie gardée','Envoi arrêté' in T(pg,'#pub-status') and pg.input_value('[name=title]')!='' and pg.is_enabled('form button[type=submit]'),T(pg,'#pub-status'))
        # coupure réseau : même repère au second envoi
        pg=page(b,f,on=True,net=1); send(pg); pg.wait_for_function("document.getElementById('pub-status').textContent.includes('Connexion impossible')",timeout=8000); send(pg); done(pg); chk(f+' renvoi : même repère',len(pg.sent)==2 and pg.sent[0][1]['lot']==pg.sent[1][1]['lot'],[x[1].get('lot') for x in pg.sent])
        # déjà en attente
        pg=page(b,f,on=True,dup=[{'key':'','url':'','waiting':True,'title':'Planifier le potager collectif en temps de crise','year':'2024' if f=='publication' else '2026','type':'book','doi':''}]); send(pg); pg.wait_for_selector('#dup-go'); t=T(pg,'#dup'); chk(f+' doublon en attente','attend la validation du laboratoire' in t and 'en attente de validation' in t and pg.sent==[] and pg.locator('#dup a').count()==0,t); v=ax(pg); chk(f+' axe doublon',v==[],v); pg.click('#dup-go'); done(pg); chk(f+' envoyer quand même',len(pg.sent)==1)
        for w in (375,320):
            pg=page(b,f,on=True,admin=True,w=w,refuse=401); send(pg); ask(pg); pg.wait_for_timeout(500); chk(f'{f} {w}',pg.evaluate('document.documentElement.scrollWidth<=innerWidth')); pg.screenshot(path=OUT+f'fa-{f}{w}.png')
        chk(f+' JS fin',pg.errs==[],pg.errs)
    b.close()
finally: srv.terminate()
print('TOTAL',sum(res),'/',len(res))
