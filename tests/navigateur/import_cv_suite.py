from commun import *
import sys,json,time,threading
src=open(ICI+'/import_cv.py',encoding='utf-8').read(); head=src[:src.index("try:\n  with sync_playwright")].replace('P=8901','P=8905'); exec(head)
COMM="""Communications dans des colloques
Durand M., Valmont J.-Ph. (2020), « Parler en public de la stratégie », XXIXe conférence de l'AIMS, Lyon, France, 3-5 juin 2020.
Durand M., Valmont J.-Ph. (2020), « Une autre communication sur la gouvernance », Conférence AIMS.
Valmont J.-Ph. (2020), « Encore une communication sur les groupes », Conférence annuelle AIMS, Lyon.
Valmont J.-Ph. (2019), « Une communication d'une autre année », Conférence AIMS.
Articles
Valmont J.-Ph. (2018). La place des organisations dans la société. Revue A, 12(3), 4-9. https://doi.org/10.1000/juste
Valmont J.-Ph. (2015). Un article introuvable partout. Revue B, 1(2), 4-9."""
D={'creatorType':'author','firstName':'Jean-Philippe','lastName':'Valmont'}; Z=lambda k,t,d,typ='journalArticle',**o:{'key':k,'title':t,'date':d,'itemType':typ,'zoteroUrl':'https://www.zotero.org/users/1/items/'+k,'doi':'','creators':[D],**o}
LIB=[Z('AAAAAAA1','La place des organisations dans la société','2018',volume='12',issue='3',pages='4-9',publicationTitle='Revue A'),Z('AAAAAAA2','Un article oublié dans le CV <b>x</b>','2017',publicationTitle='Revue C'),Z('AAAAAAA3','Un article trop ancien','1999'),Z('AAAAAAA4','Un livre : type absent du CV','2020','book'),
 {**Z('AAAAAAA5','Article d’un homonyme','2018'),'creators':[{'creatorType':'author','firstName':'Paul','lastName':'Valmont'}]},Z('AAAAAAA6','The role of the right identifier in an article','2018',publicationTitle='Revue A',language='en'),Z('AAAAAAA7','Communication connue de Zotero','2019-06','conferencePaper',conferenceName='28e conférence AIMS',place='Dakar, Sénégal',tex={'x-audience':'International','x-peerreviewing':'Yes','x-proceedings':'No'})]
PEOPLE="const CHERCHEURS=[{nom:'Jean-Philippe Valmont',variantes:[],actif:true,idref:''},{nom:'Alice Autre',variantes:[],actif:true}];"
bad=[]
def extra(pg,slow=0,lib=LIB,people=True):
    def rt(r):
        u=r.request.url
        if u.endswith('/chercheurs.js') and people: return r.fulfill(content_type='application/javascript',body=PEOPLE)
        if 'functions/public-suivi' in u: return r.fulfill(json={'items':lib}) if lib is not None else r.fulfill(status=500,json={})
        if 'functions/lectures' in u: bad.append(json.loads(r.request.post_data)); return r.fulfill(json={'ok':True}) if len(bad)!=2 else r.fulfill(status=429,json={'message':'Trop d’envois.'})
        r.fallback()
    pg.route('**/*',rt); pg.reload(); pg.wait_for_timeout(400)
try:
  with sync_playwright() as p:
    b=p.chromium.launch(); T=lambda s: pg.locator('#rows tr',has_text=s).first
    # affichage immédiat, remplissage au fil de l'eau (services ralentis dans la page)
    pg=page(b); pg.evaluate("(()=>{const f=window.fetch;window.LOG=[];window.fetch=async(u,o)=>{const s=String(u);const w=s.includes('crossref')?700:s.includes('openalex')?300:s.includes('livres')?900:s.includes('hal-check')?800:s.includes('public-suivi')?1500:0;LOG.push([Math.round(performance.now()),s.slice(0,60)]);await new Promise(r=>setTimeout(r,w));return f(u,o)}})()")
    pg.fill('#paste',CV2); t0=time.time(); pg.click('#analyse'); pg.wait_for_selector('#rows tr'); d=time.time()-t0; chk('tableau immédiat',d<.6 and pg.locator('#rows tr').count()==23,d); chk('tout en recherche',pg.inner_text('#rows').count('Recherche…')==23 and pg.locator('#go').is_disabled() and pg.locator('[data-edit]').count()==0 and pg.is_visible('#cv-skip') and pg.is_visible('#card-settings') and pg.is_hidden('#card-bilan')); v=ax(pg); chk('axe recherche',v==[],v); chk('réglages accessibles',pg.locator('#declarant').is_enabled())
    pg.select_option('#optHal','yes'); seen=set(); part=0
    while pg.evaluate("document.getElementById('analyse').disabled") and time.time()-t0<60:
        seen.add(pg.inner_text('#cv-search-text')); n=pg.inner_text('#rows').count('Recherche…'); part=part or (0<n<23 and n)
        if part and part is not True: pg.locator('#card-preview').screenshot(path=OUT+'cv11.png'); part=True
        pg.wait_for_timeout(120)
    print('   ',round(time.time()-t0,1),'s',seen); chk('remplissage progressif',part is True); chk('étapes annoncées',any('HAL' in x for x in seen) and any('OpenAlex, la BnF' in x for x in seen) and any('Crossref pour' in x for x in seen))
    chk('fin','Recherche terminée : 5 prêtes, 17 à relire' in pg.inner_text('#cv-search-text') and pg.is_hidden('#cv-skip') and pg.is_hidden('#cv-search-bar'),pg.inner_text('#cv-search-text')); chk('réglage gardé',pg.input_value('#optHal')=='yes'); chk('à relire en tête','À relire' in pg.locator('#rows tr').first.inner_text())
    L=pg.evaluate('LOG'); oa=[x[0] for x in L if 'openalex' in x[1]]; cr=[x[0] for x in L if 'crossref' in x[1]]; chk('Crossref par titre après OpenAlex',len(cr)>5 and min(oa)<cr[2]); chk('JS',pg.errs==[],pg.errs)
    # arrêt
    pg=page(b); pg.evaluate("(()=>{const f=window.fetch;window.fetch=async(u,o)=>{if(String(u).includes('openalex'))await new Promise(r=>setTimeout(r,500));return f(u,o)}})()"); pg.fill('#paste',CV2); pg.click('#analyse'); pg.wait_for_function("document.getElementById('cv-search-text').textContent.includes('OpenAlex')"); pg.click('#cv-skip'); pg.wait_for_function("!document.getElementById('analyse').disabled",timeout=20000); chk('arrêt','Recherche arrêtée' in pg.inner_text('#cv-search-text') and 'Recherche…' not in pg.inner_text('#rows') and pg.locator('[data-edit]').count()==23,pg.inner_text('#cv-search-text'))
    # colloques
    pg=page(b); extra(pg); run(pg,COMM); print('   ',pg.inner_text('#chips').replace('\n',' ')); t=T('Une autre communication').inner_text(); chk('repris du CV','Repris du même colloque : ville, pays, date' in t and 'Lyon, France' in t,t); t=T('Encore une').inner_text(); chk('pays ajouté à la ville','Lyon, France' in t and 'Repris' in t,t); t=T('autre année').inner_text(); chk('repris de Zotero, autre année','Dakar, Sénégal' in t and 'comité de lecture' in t and 'Lyon' not in t,t)
    T('Parler en public').locator('[data-edit]').click(); chk('champs X2HAL',pg.locator('.edit-row [data-e=peer]').count()==1); pg.select_option('[data-e=peer]','Yes'); pg.select_option('[data-e=audience]','International'); pg.select_option('[data-e=invited]','Yes'); v=ax(pg); chk('axe colloque',v==[],v); pg.click('[data-ok]'); chk('annonce','repris pour 2 autres communications' in pg.inner_text('#cv-search-text'),pg.inner_text('#cv-search-text'))
    e=pg.locator('.edit-row'); t=e.inner_text(); chk('ligne suivante pré-remplie','Une autre communication' in e.locator('[data-e=title]').input_value() and e.locator('[data-e=peer]').input_value()=='Yes' and e.locator('[data-e=invited]').input_value()=='' and t.count('repris du même colloque')==5,t); e.screenshot(path=OUT+'cv12.png'); pg.click('[data-cancel]')
    # mal lue
    T('Un article introuvable').locator('[data-edit]').click(); pg.fill('[data-e=title]','Un article corrigé'); pg.click('[data-bad]'); pg.wait_for_timeout(200); x=bad[0]; chk('signalement',x['line'].startswith('Valmont J.-Ph. (2015)') and x['read']['title']=='Un article introuvable partout' and x['fixed']['title']=='Un article corrigé' and set(x)=={'line','read','fixed'},x); chk('merci','Ligne signalée' in pg.inner_text('.bad-line') and pg.locator('[data-bad]').count()==0); pg.click('[data-ok]')
    T('Un article corrigé').locator('[data-edit]').click(); chk('déjà signalée',pg.locator('[data-bad]').count()==0); pg.click('[data-cancel]'); T('Encore une').locator('[data-edit]').click(); pg.click('[data-bad]'); pg.wait_for_timeout(200); chk('échec expliqué','Trop d’envois' in pg.inner_text('.bad-line') and pg.locator('[data-bad]').is_enabled()); pg.click('[data-cancel]')
    # comparaison
    pg.locator('#card-bilan').scroll_into_view_if_needed(); t=pg.inner_text('#bilan-cmp'); chk('chercheur deviné',pg.input_value('#bilan-who')=='Jean-Philippe Valmont'); print('   ',t); pg.click('#bilan-miss summary'); l=pg.locator('#bilan-miss-list li').all_inner_texts(); chk('absentes du CV',len(l)==2 and 'oublié dans le CV <b>x</b>' in l[1] and 'connue de Zotero' in l[0],l); chk('portée','2 publications sont' in t and 'depuis 2015' in t and 'communications et articles' in t,t); v=ax(pg); chk('axe comparaison',v==[],v); pg.locator('#card-bilan').screenshot(path=OUT+'cv13.png')
    pg.select_option('#bilan-who','Alice Autre'); chk('autre nom','Tout ce que Zotero contient' in pg.inner_text('#bilan-cmp') and pg.is_hidden('#bilan-miss')); pg.select_option('#bilan-who',''); chk('aucun nom','Choisissez un nom' in pg.inner_text('#bilan-cmp')); chk('JS colloques',pg.errs==[],pg.errs)
    pg.reload(); pg.wait_for_timeout(400); pg.click('#cv-draft-go'); pg.wait_for_selector('#card-bilan:not([hidden])'); chk('reprise',pg.locator('#rows tr').count()==6 and 'Repris du même colloque' in pg.inner_text('#rows') and pg.is_hidden('#cv-search') and pg.input_value('#bilan-who')=='Jean-Philippe Valmont',pg.locator('#rows tr').count())
    # Zotero muet ; 320 px ; BibTeX sans recherche ni bilan
    pg=page(b,320); extra(pg,lib=None); run(pg,COMM); chk('Zotero muet','comparaison impossible' in pg.inner_text('#bilan-cmp') and pg.is_visible('#dup-warn')); T('Parler en public').locator('[data-edit]').click(); chk('320 déborde pas',pg.evaluate('document.documentElement.scrollWidth<=innerWidth')); v=ax(pg); chk('axe 320',v==[],v)
    run(pg,'@article{a,title={Un titre},author={Durand, Marie},year={2020},journal={Revue}}'); chk('BibTeX',pg.is_hidden('#cv-search') and pg.is_hidden('#card-bilan') and 'Importer 1' in pg.text_content('#go')); chk('JS fin',pg.errs==[],pg.errs)
    # page Journal
    c=b.new_context(viewport={'width':1280,'height':900}); pg=c.new_page(); pg.errs=[]; pg.on('pageerror',lambda e:pg.errs.append(str(e))); pg.on('dialog',lambda d:d.accept()); dels=[]
    WID="window.netlifyIdentity=(function(){const h={},u={email:'a@b.fr',jwt:async()=>'t'};return{on(e,f){h[e]=f},init(){h.init&&h.init(u)},open(){},close(){},logout(){h.logout&&h.logout()},currentUser(){return u}}})();"
    IT=[{'id':'9000000000001-00000001','at':'2026-12-27T22:00:00Z','line':'Durand <img src=x onerror=window.XSS=1> 2020','read':{'title':'A','pubType':'book'},'fixed':{'title':'B','pubType':'book','date':'2020'}},{'id':'9000000000002-00000001','at':'2026-12-27T21:00:00Z','line':'Ligne sans correction','read':{'title':'A'},'fixed':{'title':'A'}}]
    def rj(r):
        u=r.request.url
        if 'identity.netlify' in u: return r.fulfill(content_type='application/javascript',body=WID)
        if 'admin-lectures' in u:
            if r.request.method=='POST': dels.append(json.loads(r.request.post_data)); return r.fulfill(json={'deleted':1})
            return r.fulfill(json={'items':IT})
        if 'functions/admin-journal' in u: return r.fulfill(json={'events':[],'next':None})
        r.continue_() if 'localhost' in u else r.abort()
    pg.route('**/*',rj); pg.goto(f'http://localhost:{P}/admin-journal.html'); pg.wait_for_timeout(600); t=pg.inner_text('#badRows'); chk('journal : lignes',pg.locator('#badRows tr').count()==2 and 'Titre : A → B' in t and 'Année : vide → 2020' in t and 'Type' not in t and 'sans correction' in t and pg.evaluate('window.XSS')is None,t); v=ax(pg); chk('axe journal',v==[],v); pg.locator('#bad').screenshot(path=OUT+'cv14.png')
    pg.evaluate("Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>{window.COPY=t}}})"); pg.click('#badCopy'); pg.wait_for_timeout(100); t=pg.evaluate('COPY'); chk('copie','LIGNE : Durand' in t and 'CORRIGÉ : Type = book ; Titre = B ; Année = 2020' in t,t); pg.locator('[data-del]').first.click(); pg.wait_for_timeout(200); chk('effacer une',pg.locator('#badRows tr').count()==1 and dels[0]=={'action':'delete','ids':['9000000000001-00000001']}); pg.click('#badDel'); pg.wait_for_timeout(200); chk('tout effacer','Aucune ligne' in pg.inner_text('#badRows') and pg.locator('#badCopy').is_disabled()); pg.set_viewport_size({'width':375,'height':800}); chk('journal 375',pg.evaluate('document.documentElement.scrollWidth<=innerWidth')); chk('JS journal',pg.errs==[],pg.errs)
    b.close()
finally: S.terminate()
print('TOTAL',sum(res),'/',len(res))
