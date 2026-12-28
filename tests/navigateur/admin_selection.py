# Import groupé : cocher dans « Publications à examiner », importer, relire dans la page Import, écarter par lot (tout est simulé)
from commun import *
import subprocess,time,json
from playwright.sync_api import sync_playwright
U='http://localhost:8829'
srv=subprocess.Popen(['python3','-m','http.server','8829','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
STUB=open(ICI+'/admin_hal.py').read().split('STUB="""')[1].split('"""')[0]
res=[]
def ok(c,m,i=''): res.append((m,bool(c))); print(('OK  ' if c else 'FAIL'),m,'' if c else i)
C='https://shs.cairn.info/'; N=30
def d(i,cit,url,ref='cairn'): return {'citation':cit,'referentiel':ref,'id':i,'URI':url+'/id','URL':url}
IR={'sudoc':{'result':{'role':[{'unimarcCode':'070','roleName':'Auteur','doc':[
  d('9782000000001','PASSANT Adrien, « Chapitre 2. Un chapitre que seul Cairn connaît », dans : AUTRE Ana. Le livre inventé. Caen, Éditions Test, Essais, 2025, p. 11 - 29.',C+'livre--9782000000001-page-11?lang=fr')]}]}}}
def h(i,t,ty): return {'halId':i,'uri':'https://hal.science/'+i,'doi':'','title':t,'year':2025,'type':ty,'authors':['Adrien Passant'],'venue':'Revue inventée','inColl':False}
HAL=[h('hal-01111111','Un article déjà complet dans HAL','ART'),h('hal-02222222','Une communication présentée à Lyon','COMM')]+[h('hal-030000%02d'%i,'Homonyme numéro %d'%i,'ART') for i in range(N)]
NOT={'hal-01111111':{'pubType':'journalArticle','title':'Un article déjà complet dans HAL','authors':[{'firstName':'Adrien','lastName':'Passant'}],'date':'2025-03','publication':'Revue inventée','articleVolume':'4','articleIssue':'2','articlePages':'1-9','doi':'','halId':'hal-01111111','language':'fr','tags':[]},
 'hal-02222222':{'pubType':'conferencePaper','title':'Une communication présentée à Lyon','authors':[{'firstName':'Adrien','lastName':'Passant'}],'date':'2025','doi':'','halId':'hal-02222222','language':'fr','tags':[],'conferenceName':'Colloque inventé','conf':{'city':'Lyon','country':'FR','startDate':'2025-05-12','endDate':'2025-05-13','audience':'','peer':'Yes','invited':'No','proceedings':'No'}}}
S={'ign':{},'fail':0}; posts=[]; sent=[]; hids=[]; asked=[]
def setup(b,w=1280):
    cx=b.new_context(viewport={'width':w,'height':900}); cx.add_init_script('window.CROSSREF_GAP=0'); errs=[]; first={'hal':1}
    cx.on('page',lambda pg:pg.on('pageerror',lambda e:errs.append(str(e))))
    def route(r):
        u=r.request.url
        if 'identity.netlify.com' in u: return r.fulfill(body=STUB,content_type='application/javascript')
        if 'www.idref.fr/services' in u: return r.fulfill(json=IR,headers={'Access-Control-Allow-Origin':'*'})
        if 'api.crossref.org' in u: asked.append(u); return r.fulfill(json={'message':{'items':[]}},headers={'Access-Control-Allow-Origin':'*'})
        if 'api.openalex.org' in u: return r.fulfill(json={'results':[]},headers={'Access-Control-Allow-Origin':'*'})
        if not u.startswith(U): return r.abort()
        if 'admin-items' in u: return r.fulfill(json={'items':[]})
        if 'admin-hal-ignored' in u:
            if r.request.method=='POST':
                x=json.loads(r.request.post_data); posts.append(x)
                if S['fail'] and len(posts)>=S['fail']: return r.fulfill(status=503,json={'message':'Mémoire indisponible.'})
                return r.fulfill(json={'ok':True,'done':[i['halId'] for i in x['items']]})
            return r.fulfill(json={'ignored':S['ign']})
        if 'admin-hal-author' in u:
            l=HAL if first['hal'] else []; first['hal']=0; return r.fulfill(json={'docs':l})
        if 'admin-openalex-author' in u: return r.fulfill(json={'docs':[]})
        if 'hal-check' in u: return r.fulfill(json={'matches':{}})
        if 'hal-notices' in u: i=json.loads(r.request.post_data)['ids']; hids.append(i); return r.fulfill(json={'items':[{'halId':x,'ok':x in NOT,'item':NOT.get(x),'reason':'x'} for x in i]})
        if 'functions/livres' in u: return r.fulfill(json={'down':[],'books':{}})
        if 'public-suivi' in u: return r.fulfill(json={'items':[]})
        if 'zotero-import-items' in u: x=json.loads(r.request.post_data)['items']; sent.extend(x); return r.fulfill(json={'results':[{'ok':True,'url':'https://www.zotero.org/users/1/items/BBBBBBBB'} for _ in x]})
        if '.netlify/functions' in u: return r.fulfill(json={})
        return r.continue_()
    cx.route('**/*',route); pg=cx.new_page(); pg.goto(U+'/admin-hal.html'); pg.wait_for_selector('#run'); pg.wait_for_timeout(300)
    pg.select_option('#whoSel','Adrien Passant'); pg.click('#run'); pg.wait_for_function("!document.getElementById('run').disabled",timeout=60000); return cx,pg,errs
sp=lambda t:t.replace('\u00a0',' ')
wide='document.documentElement.scrollWidth<=innerWidth+1'
def axe(pg): pg.add_script_tag(content=AXE); return [v['id'] for v in pg.evaluate("axe.run(document,{runOnly:['wcag2a','wcag2aa']})")['violations']]
try:
  with sync_playwright() as p:
    b=p.chromium.launch(); cx,pg,errs=setup(b)
    T=lambda s:pg.locator('#rows tr',has_text=s).first
    ok(pg.locator('#rows tr').count()==N+3,'liste complète',pg.locator('#rows tr').count()); ok(pg.is_disabled('#bulkImport') and pg.is_disabled('#bulkDrop'),'rien de coché : boutons inactifs')
    pg.fill('#q','Homonyme'); pg.wait_for_timeout(300); pg.check('#pickAll'); ok('(%d)'%N in pg.inner_text('#bulkImport'),'« Tout cocher » suit les filtres',pg.inner_text('#bulkImport'))
    pg.fill('#q',''); pg.wait_for_timeout(300); ok(pg.evaluate("document.getElementById('pickAll').indeterminate") and pg.locator('[data-pick]:checked').count()==N,'les cases restent, les autres lignes ne sont pas cochées')
    pg.fill('#q','Lyon'); pg.wait_for_timeout(300); ok(pg.is_disabled('#bulkDrop'),'une ligne cochée mais masquée par un filtre ne compte pas'); pg.fill('#q',''); pg.wait_for_timeout(300)
    # écarter par lot
    pg.click('#bulkDrop'); pg.wait_for_function("document.getElementById('sIgn').textContent=='%d'"%N); ok([len(x['items']) for x in posts]==[25,5] and all(x['action']=='ignore' for x in posts),'30 écartées en deux envois',[len(x['items']) for x in posts]); ok(pg.locator('#rows tr').count()==3,'il reste trois lignes')
    pg.select_option('#view','ignored'); ok(pg.is_hidden('#bulkImport') and 'Rétablir' in pg.inner_text('#bulkDrop'),'vue Écartées : rétablir'); pg.check('#pickAll'); posts.clear(); S['fail']=2; pg.click('#bulkDrop'); pg.wait_for_function("document.getElementById('sIgn').textContent=='5'")
    pg.wait_for_timeout(200); m=sp(pg.inner_text('body')); ok('25 publications rétablies sur 30' in m and 'Mémoire indisponible' in m,'panne au milieu : dite, le reste est gardé'); S['fail']=0
    posts.clear(); pg.check('#pickAll'); pg.click('#bulkDrop'); pg.wait_for_function("document.getElementById('sIgn').textContent=='0'"); ok(len(posts[0]['items'])==5,'le reste rétabli ensuite')
    pg.select_option('#view','known'); ok(pg.is_hidden('#bulk'),'pas de cases pour « Déjà dans Zotero »'); pg.select_option('#view','todo')
    v=axe(pg); ok(not v,'axe, liste',v)
    # importer
    for s in ('déjà complet','présentée à Lyon','seul Cairn'): T(s).locator('[data-pick]').check()
    pg.screenshot(path=OUT+'sel1280.png'); 
    with cx.expect_page() as w: pg.click('#bulkImport')
    im=w.value; im.wait_for_selector('#rows tr',timeout=20000); im.wait_for_function("!document.getElementById('analyse').disabled",timeout=30000); im.wait_for_timeout(300)
    ok(pg.locator('.tag.ok',has_text='envoyée vers Import').count()==3 and pg.locator('[data-pick]:checked').count()==0,'liste d’origine : trois lignes marquées, décochées')
    R=lambda s:im.locator('#rows tr',has_text=s).first
    ok(im.locator('#rows tr').count()==3 and sorted(hids[0])==['hal-01111111','hal-02222222'],'trois lignes, notices HAL lues dans HAL',im.inner_text('#load-status')); ok('Publications à examiner' in sp(im.inner_text('#load-status')) and 'selection' not in im.url,'message, adresse propre',im.url)
    ok(im.is_hidden('#paste') and im.is_hidden('#file') and im.inner_text('#h-load').lower()=='votre sélection' and im.is_hidden('#desc-cv') and 'Complément terminé' in im.inner_text('#cv-search-text'),'zone « Coller un CV » repliée, « Complément »',im.inner_text('#card-load'))
    ok(len(asked)<=1 and not any('complet' in u for u in asked),'notices HAL non recherchées ailleurs',asked)
    t=R('déjà complet').inner_text(); ok('Reconnue dans HAL' in t and R('déjà complet').locator('input').is_checked(),'article : reconnu, coché',t)
    t=R('présentée à Lyon').inner_text(); ok('Colloque inventé' in t and 'Lyon' in t,'communication : colloque et ville',t); ok('compléter' in t,'public manquant signalé',t); ok(R('présentée à Lyon').locator('input[type=checkbox]').is_enabled(),'… sans bloquer')
    t=R('seul Cairn').inner_text(); ok('Le livre inventé' in t and 'Éditions Test' in t and '11-29' in t,'chapitre de Cairn : livre, éditeur, pages',t); ok('Reconnue dans Cairn' in t,'chapitre : Cairn fait foi',t)
    v=axe(im); ok(not v,'axe, aperçu',v); im.screenshot(path=OUT+'sel_import.png',full_page=True)
    for w in (375,320): im.set_viewport_size({'width':w,'height':900}); ok(im.evaluate(wide),'aperçu à %d px'%w); im.screenshot(path=OUT+'sel_import%d.png'%w)
    im.set_viewport_size({'width':1280,'height':900})
    im.reload(); im.wait_for_timeout(500); ok(im.is_visible('#cv-draft') and im.is_visible('#paste'),'page rechargée : reprise proposée'); im.click('#cv-draft-go'); im.wait_for_timeout(300); ok(im.locator('#rows tr').count()==3 and len(hids)==1,'reprise sans nouvelle recherche')
    # une relecture en cours n'est jamais remplacée sans accord
    put=lambda:im.evaluate("localStorage.setItem('larequoi.selection',JSON.stringify({at:Date.now(),items:[{title:'Une autre sélection importante',year:2025,type:'ART',authors:['Morel Zoé'],srcs:['Cairn']}]}))")
    said=[]; put(); im.once('dialog',lambda g:(said.append(sp(g.message)),g.dismiss())); im.goto(U+'/import.html?selection=1'); im.wait_for_timeout(500)
    ok('3 publication(s)' in (said or [''])[0] and 'Une sélection' in im.inner_text('#cv-draft') and 'gardée' in im.inner_text('#load-status') and im.evaluate("!!localStorage.getItem('larequoi.selection')"),'refus : relecture gardée, sélection en attente',said)
    im.click('#cv-draft-go'); im.wait_for_timeout(300); ok(im.locator('#rows tr').count()==3,'… et relecture reprise'); im.evaluate("localStorage.removeItem('larequoi.selection')")
    R('seul Cairn').locator('[data-edit]').click(); x=im.inner_text('.edit-row'); ok('Référence trouvée' in x and 'Texte du CV' not in x,'relecture : ne parle pas de CV',x[:300]); im.click('[data-cancel]')
    im.click('#sel-all'); im.select_option('#declarant',index=1); im.select_option('#optHal','yes')
    if im.locator('#optComms').is_visible(): im.select_option('#optComms','no')
    im.click('#go'); im.wait_for_selector('#card-report:not([hidden])'); g={x['title'][:12]:x for x in sent}
    ok(len(sent)==3,'trois notices envoyées',list(g)); c=json.dumps(g.get('Une communic',{}),ensure_ascii=False); ok(all(k in c for k in ('conferencePaper','Colloque inventé','Lyon','2025-05-12')),'communication envoyée avec son colloque',c)
    x=g.get('Un chapitre ',{}) or next((x for x in sent if 'Cairn' in x['title']),{}); c=json.dumps(x,ensure_ascii=False); ok('bookSection' in c and '9782000000001' in c and 'Passant' in c,'chapitre envoyé avec ISBN et auteur',c)
    ok(im.is_hidden('#paste'),'reprise : zone repliée aussi'); n=im.locator('#rows tr').count(); im.click('#list-other-go'); ok(im.is_visible('#paste') and im.is_visible('#analyse') and im.is_hidden('#list-other') and im.evaluate("document.activeElement.id")=='paste' and im.locator('#rows tr').count()==n,'bouton : la zone revient, l’aperçu reste')
    im.fill('#paste','@article{a, title={Un titre}, author={Dupont, Marie}, journal={R}, year={2024}}'); im.click('#analyse'); im.wait_for_function("!document.getElementById('analyse').disabled"); ok(im.locator('#rows tr').count()==1 and im.is_visible('#paste'),'… et sert comme d’habitude')
    ok(not errs,'aucune erreur JS',errs)
    im.goto(U+'/import.html?selection=1'); im.wait_for_timeout(500); ok('plus disponible' in sp(im.inner_text('body')) or im.is_visible('#cv-draft'),'sélection déjà utilisée : dite'); cx.close()
    for w in (375,320):
        cx,pg,errs=setup(b,w); pg.locator('[data-pick]').first.check(); ok(pg.evaluate(wide) and pg.evaluate("[...document.querySelectorAll('#bulk button,#bulk label,td.pick label')].every(e=>{const r=e.getBoundingClientRect();return r.right<=innerWidth&&r.height>=36})"),'%d px : barre et cases à l’écran'%w)
        pg.locator('#bulk').scroll_into_view_if_needed(); pg.screenshot(path=OUT+'sel%d.png'%w); v=axe(pg); ok(not v and not errs,'%d px : axe et JS'%w,(v,errs)); cx.close()
finally: srv.terminate()
print('ECHECS:',[m for m,c in res if not c])
