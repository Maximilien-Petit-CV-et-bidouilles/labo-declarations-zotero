# Restaurer une sauvegarde : comparaison (automatique ou fichier), récupération des supprimées (tout est simulé)
from commun import *
import subprocess,time,json,gzip,re
from playwright.sync_api import sync_playwright
U='http://localhost:8830'
srv=subprocess.Popen(['python3','-m','http.server','8830','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
STUB=open(ICI+'/admin_hal.py').read().split('STUB="""')[1].split('"""')[0]
res=[]
def ok(c,m,i=''): res.append((m,bool(c))); print(('OK  ' if c else 'FAIL'),m,'' if c else i)
sp=lambda t:t.replace('\u00a0',' ')
L='23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
def K(i): return 'KKKKKK'+L[i//32]+L[i%32]
def it(i,**o): return {**{'key':K(i),'version':3,'itemType':'journalArticle','title':'Une notice inventée numéro %d'%i,'date':'2025','creators':[{'creatorType':'author','firstName':'Zoé','lastName':'Morel'}],'tags':[],'collections':[],'relations':{},'dateAdded':'2025-01-01T00:00:00Z'},**o}
OLD=[it(i) for i in range(40)]+[it(50,title='Un doublon supprimé exprès',DOI='10.1234/dbl'),{'key':K(60),'itemType':'note','note':'n','parentItem':K(0)},{'key':K(61),'itemType':'attachment','linkMode':'imported_url','title':'PDF','parentItem':K(0)}]
def backup(lib='1'): return json.dumps({'exportedAt':'2026-12-27T02:30:00Z','library':{'type':'users','id':lib},'count':len(OLD),'complete':True,'items':[{'key':d['key'],'data':d} for d in OLD]})
def fresh(): return [it(i) for i in range(30,38)]+[it(38,title='Titre <b>corrigé</b> depuis',date='2026'),it(39,deleted=1),it(70,title='Version gardée du doublon',DOI='10.1234/dbl')]
S={'now':fresh(),'fail':0,'past':[],'rev':True}; posts=[]; urls=[]; reads=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    def page(w=1280):
        pg=b.new_context(viewport={'width':w,'height':900}).new_page(); pg.errs=[]; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
        def route(r):
            u=r.request.url
            if 'identity.netlify.com' in u: return r.fulfill(body=STUB,content_type='application/javascript')
            if not u.startswith(U): return r.abort()
            if 'functions' in u: urls.append(u)
            if 'admin-backup?list=1' in u: return r.fulfill(json={'backups':['zotero-2026-12-27.json.gz','zotero-2026-12-26.json.gz']})
            if 'admin-backup?' in u: return r.fulfill(body=gzip.compress(backup().encode()),headers={'Content-Type':'application/gzip'})
            if 'history=1' in u: return r.fulfill(json={'batches':S['past']})
            if 'admin-restore' in u:
                if r.request.method=='GET':          # par morceaux de 4 notices
                    at=int(re.search(r'start=(\d+)',u).group(1)); reads.append(at); time.sleep(S.get('lent',0))
                    if S.get('bouge') and at: S['bouge']-=1; return r.fulfill(status=409,json={'message':'La bibliothèque vient de changer.'})
                    return r.fulfill(json={'library':{'type':'users','id':'1'},'items':S['now'][at:at+4],'total':len(S['now']),'version':'5','next':at+4 if at+4<len(S['now']) else None})
                x=json.loads(r.request.post_data); posts.append(x)
                if x.get('action')=='undo': return r.fulfill(json={'results':[{'key':K(38),'ok':True}]})
                if x.get('action')=='revert': return r.fulfill(json={'id':'1234567890123-0123abcd' if S['rev'] else None,'results':[{'key':d['key'],'ok':S['rev'],**({} if S['rev'] else {'message':'Modifiée depuis la comparaison : laissée intacte.'})} for d in x['items']]})
                if S['fail'] and len(posts)>=S['fail']: return r.fulfill(status=502,json={'message':'Zotero ne répond pas.'})
                return r.fulfill(json={'results':[{'key':d['key'],'ok':True,'how':'corbeille' if d['key']==K(39) else 'recréée'} for d in x['items']]})
            return r.continue_()
        pg.route('**/*',route); pg.goto(U+'/admin-restaurer.html'); pg.wait_for_selector('#source option[value^=zotero]',state='attached'); pg.wait_for_timeout(200); return pg
    def compare(pg): pg.click('#go'); pg.wait_for_function("!document.getElementById('go').disabled"); pg.wait_for_timeout(100)
    n=lambda pg,i:pg.inner_text('#'+i)
    def axe(pg): pg.add_script_tag(content=AXE); return [v['id'] for v in pg.evaluate("axe.run(document,{runOnly:['wcag2a','wcag2aa']})")['violations']]
    # grande bibliothèque : avancement affiché, relue si elle change, refus si elle change sans arrêt
    for w in (1280,375,320):
        pg=page(w); reads.clear(); S['lent']=.6; pg.click('#go'); pg.wait_for_function("document.getElementById('info').textContent.includes('sur')"); ok(re.search('[48] sur 11',sp(n(pg,'info'))),'avancement %d'%w,n(pg,'info')); ok(pg.evaluate('document.documentElement.scrollWidth')<=w,'sans débordement %d'%w); pg.screenshot(path=OUT+'avancement%d.png'%w)
        S['lent']=0; pg.wait_for_function("!document.getElementById('go').disabled"); ok(reads==[0,4,8] and n(pg,'nDeleted')=='32','trois morceaux',reads); pg.close()
    pg=page(); reads.clear(); S['bouge']=1; compare(pg); ok(reads==[0,4,0,4,8] and n(pg,'nDeleted')=='32','relue après un changement',reads)
    S['bouge']=9; compare(pg); ok(pg.is_hidden('#results') and 'la comparaison serait fausse' in n(pg,'msg'),'change sans arrêt : refus',n(pg,'msg')); pg.screenshot(path=OUT+'refus.png'); S['bouge']=0; ok(not pg.errs,'aucune erreur JS',pg.errs); pg.close(); urls.clear()
    pg=page(); ok(pg.is_hidden('#fileBox') and pg.is_hidden('#results'),'liste des sauvegardes, rien comparé'); compare(pg)
    ok([n(pg,x) for x in ('nDeleted','nModified','nAdded','nSame')]==['32','1','1','8'],'quatre compteurs',[n(pg,x) for x in ('nDeleted','nModified','nAdded','nSame')]); ok(any('lecture=1' in u for u in urls) and not posts,'lue pour comparaison, rien d’écrit')
    t=sp(pg.inner_text('#rows')); ok('Dans la corbeille' in t and 'doublon probable' in t and '1 fichier (PDF ou capture) sera à rajouter' in t and '1 note ou lien joint sera récupéré' in t,'états expliqués',t[:600])
    ok(pg.is_disabled('#restore') and pg.locator('[data-pick]:checked').count()==0,'rien de coché d’avance'); pg.check('#pickAll'); ok(n(pg,'restore')=='Récupérer la sélection (31)' and not pg.locator('#rows tr',has_text='doublon supprimé').locator('input').is_checked(),'« Tout cocher » laisse les doublons',n(pg,'restore'))
    ok(not axe(pg),'axe, supprimées',axe(pg)); pg.screenshot(path=OUT+'rest1280.png')
    said=[]; pg.once('dialog',lambda d:(said.append(sp(d.message)),d.dismiss())); pg.click('#restore'); pg.wait_for_timeout(200); ok('31 éléments' in said[0] and not posts,'confirmation refusée : rien d’envoyé',said)
    S['fail']=2; pg.once('dialog',lambda d:d.accept()); pg.click('#restore'); pg.wait_for_selector('#msg.error'); m=sp(n(pg,'msg')); a=len(posts[0]['items']); ok(a==20 and '19 éléments récupérés sur 31' in m and 'ne répond pas' in m,'panne au 2e envoi : dite',(a,m)); ok(K(60) in [d['key'] for d in posts[0]['items']] and K(61) not in [d['key'] for d in posts[0]['items']] and posts[0]['library']=={'type':'users','id':'1'},'la note part avec sa notice, pas le PDF')
    ok(n(pg,'restore')=='Récupérer la sélection (12)','le reste est encore coché',n(pg,'restore')); S['fail']=0; pg.once('dialog',lambda d:d.accept()); pg.click('#restore'); pg.wait_for_selector('#msg.ok'); ok('12 éléments récupérés' in sp(n(pg,'msg')) and pg.locator('.tag.ok').count()==31 and pg.locator('[data-pick]').count()==1,'puis récupéré',n(pg,'msg'))
    pg.select_option('#view','modified'); pg.click('.diff summary'); t=sp(pg.inner_text('#rows')); ok('Titre <b>corrigé</b> depuis' in t and 'Sauvegarde : 2025' in t and 'Aujourd’hui : 2026' in t and pg.is_hidden('#bulk') and pg.locator('#rows b').count()==0,'modifiée : avant et après',t); ok(not axe(pg),'axe, modifiées'); pg.screenshot(path=OUT+'rest_mod.png')
    ok(pg.is_disabled('#revert') and pg.locator('[data-field]:checked').count()==0 and pg.locator('[data-field]').count()==2,'aucun champ coché d’avance'); pg.check('[data-field=title]'); ok('1 champ coché dans 1 notice' in sp(n(pg,'fieldN')),'compte des champs',n(pg,'fieldN'))
    c=len(posts); said=[]; pg.once('dialog',lambda d:(said.append(sp(d.message)),d.dismiss())); pg.click('#revert'); pg.wait_for_timeout(150); ok(len(posts)==c and 'seront remplacées' in said[0],'refus : rien d’envoyé')
    S['rev']=False; pg.once('dialog',lambda d:d.accept()); pg.click('#revert'); pg.wait_for_selector('#msg.error'); ok('laissée intacte' in n(pg,'rows') and pg.is_hidden('#past'),'refus de Zotero expliqué'); S['rev']=True; compare(pg); pg.select_option('#view','modified'); pg.click('.diff summary'); pg.check('[data-field=title]')
    pg.once('dialog',lambda d:d.accept()); pg.click('#revert'); pg.wait_for_selector('#msg.ok'); x=posts[-1]; ok(x['action']=='revert' and x['items']==[{'key':K(38),'version':3,'itemType':'journalArticle','set':{'title':'Une notice inventée numéro 38'}}],'seul le champ coché part, avec la version vue',x); ok('Remise en état' in n(pg,'rows') and pg.locator('[data-field]').count()==0 and pg.is_visible('#past'),'notice marquée, annulation proposée')
    ok(not axe(pg),'axe, remises en état',axe(pg)); pg.screenshot(path=OUT+'rest_past.png',full_page=True); pg.once('dialog',lambda d:d.accept()); pg.click('[data-undo]'); pg.wait_for_function("document.getElementById('pastList').textContent.includes('Annulée')"); ok(posts[-1]=={'action':'undo','id':'1234567890123-0123abcd'} and pg.is_hidden('#results'),'annulation')
    compare(pg)
    pg.select_option('#view','added'); ok('Version gardée' in n(pg,'rows'),'ajoutées'); ok(not pg.errs,'aucune erreur JS',pg.errs)
    # fichier de l'ordinateur
    pg.select_option('#source','file'); ok(pg.is_visible('#fileBox'),'choix d’un fichier'); compare(pg); ok('Choisissez d’abord' in n(pg,'msg'),'sans fichier : dit')
    for name,data,word in (('a.json',b'rien','lisible'),('b.gz',b'\x1f\x8bcasse','abîmé'),('c.json',backup('2').encode(),'autre bibliothèque')):
        pg.set_input_files('#file',{'name':name,'mimeType':'application/octet-stream','buffer':data}); compare(pg); ok(word in n(pg,'msg') and pg.is_hidden('#results'),'fichier refusé : '+word,n(pg,'msg'))
    for name,data in (('s.json',backup().encode()),('s.json.gz',gzip.compress(backup().encode()))):
        pg.set_input_files('#file',{'name':name,'mimeType':'application/octet-stream','buffer':data}); compare(pg); ok(n(pg,'nDeleted')=='32',name+' accepté',n(pg,'msg'))
    ok(not pg.errs,'aucune erreur JS (fichiers)',pg.errs); pg.close()
    S['past']=[{'id':'1234567890123-0123abcd','at':'2026-12-28T10:00:00Z','by':'admin@labo.fr','from':'x','undone':False,'items':[{'key':K(1),'title':'T <i>x</i>','fields':['Titre']}]}]
    for w in (375,320):
        pg=page(w); ok(pg.is_visible('[data-undo]') and 'admin@labo.fr' in n(pg,'past'),'%d px : historique relu'%w); compare(pg); pg.select_option('#view','modified'); pg.click('#rows .diff summary'); pg.screenshot(path=OUT+'rest_mod%d.png'%w,full_page=True); ok(pg.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),'%d px : modifiées'%w); pg.select_option('#view','deleted'); pg.check('[data-pick]'); ok(pg.evaluate('document.documentElement.scrollWidth<=innerWidth+1&&[...document.querySelectorAll("#results button,#results input,#results select")].every(e=>e.getBoundingClientRect().right<=innerWidth)'),'%d px : rien ne sort de l’écran'%w); ok(not axe(pg) and not pg.errs,'%d px : axe et JS'%w); pg.locator('#results').scroll_into_view_if_needed(); pg.screenshot(path=OUT+'rest%d.png'%w); pg.close()
srv.terminate(); print('ECHECS:',[m for m,c in res if not c])
