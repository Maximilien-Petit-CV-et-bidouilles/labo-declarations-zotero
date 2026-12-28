from commun import *
import subprocess,time,json,re
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright
P=8901; S=subprocess.Popen(['python3','-m','http.server',str(P),'--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
axe=AXE; res=[]
def chk(n,c,i=''): res.append(bool(c)); print('OK  ' if c else 'FAIL',n,'' if c else i)
CV2=open(ICI+'/donnees/cv-page-web.txt',encoding='utf-8').read(); X=open(ICI+'/donnees/cv-styles.txt',encoding='utf-8').read()
def doc(i,title,year,typ,authors): return {'id':i,'uri':'https://hal.science/'+i+'v1','doi':'','title':title,'year':year,'type':typ,'authors':authors,'inColl':False}
def page(b,w=1280,hal=True,cross=True):
    c=b.new_context(viewport={'width':w,'height':900}); pg=c.new_page(); pg.errs=[]; pg.posts=[]; pg.cr=[]; pg.hal=[]; pg.oa=[]; pg.oaDown=not cross; pg.livres=[]; pg.sug=[]; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
    pg.add_init_script('window.CROSSREF_GAP=0')
    def route(r):
        u=r.request.url
        if 'api.crossref.org' in u:
            q=parse_qs(urlparse(u).query); pg.cr.append(q)
            if not cross: return r.abort()
            it=[]
            if 'filter' in q:
                if '10.1000/rasi.006.0020' in q['filter'][0]: it.append({'DOI':'10.1000/rasi.006.0020','type':'journal-article','title':["Planifier l'économique dans le jardin, l'actualité radicale de Victor Lorival"],'issued':{'date-parts':[[2026]]},'ISSN':['1234-5679'],'author':[{'given':'Jean-Marie','family':'Tavernel'},{'given':'Judith','family':'Roche-Lambertin'}]})
                if '10.1000/rasi.007.0009' in q['filter'][0]: it.append({'DOI':'10.1000/rasi.007.0009','type':'journal-article','title':['Tout autre chose'],'issued':{'date-parts':[[2026]]},'author':[]})
            elif q['query.bibliographic'][0].startswith('Incertitude'): it.append({'DOI':'10.1000/rfg.203.15-24','type':'journal-article','title':['Incertitude(s) et Jardinage(s)'],'issued':{'date-parts':[[2010,4]]},'container-title':['Revue française de gestion'],'volume':'36','issue':'203','page':'15-24','ISSN':['0338-4551','1777-5663'],'author':[{'given':'Véronique','family':'Pervenche'},{'given':'Jean-Philippe','family':'Valmont'},{'given':'Audrey','family':'Roncier'}]})
            return r.fulfill(json={'message':{'items':it}},headers={'access-control-allow-origin':'*'})
        if 'api.openalex.org' in u:
            pg.oa.append(parse_qs(urlparse(u).query)['filter'][0]); f=pg.oa[-1]
            if pg.oaDown: return r.fulfill(status=429,json={},headers={'access-control-allow-origin':'*'})
            W=lambda t,y,a,**k:{'id':'https://openalex.org/W1','doi':k.get('doi'),'title':t,'publication_year':y,'type':'article','primary_location':{'source':{'display_name':k.get('j','HAL'),'type':'journal' if k.get('j') else 'repository'}},'biblio':{'volume':'18','issue':'4','first_page':'373','last_page':'374'},'authorships':[{'author':{'display_name':n}} for n in a]}
            l=[]
            if 'Sept œuvres' in f: l=[W('Sept oeuvres pour jardiner en 2035 : polyphonie botanique et désir de compost',2025,['Paul-Jules Castelan','Jean-Philippe Valmont'],doi='https://doi.org/10.1000/sept',j='Projectics')]
            if 'On a tous quelque chose' in f: l=[W('Nous avons tous quelque chose en nous d’Achille Quorn <img src=x onerror=window.XSS=3>',2015,['Jean-Philippe Valmont'],doi='https://doi.org/10.1000/quorn',j='M@n@gement'),W('Tous quelque chose en nous Achille Quorn',2014,['Jean-Philippe Valmont'],j='Autre')]
            return r.fulfill(json={'results':l},headers={'access-control-allow-origin':'*'})
        if 'functions/livres' in u:
            its=json.loads(r.request.post_data)['items']; pg.livres.append(its); B=lambda t,y,**k:{'source':k.get('s','BnF'),'url':'https://catalogue.bnf.fr/ark:/12148/cb1','title':t,'sub':k.get('sub',''),'year':y,'publisher':'Éditions EMS','place':'Caen','isbn':'978-2-84769-600-4','edition':'','authors':[{'family':'Valmont','given':'Jean-Philippe'}]}
            return r.fulfill(json={'down':['Sudoc'],'books':{i['k']:([B('Introduction au flip-flop management',2014)] if 'Flip' in i['title'] else [B('Lexique de gestion et jardinage',2019,sub='10e édition')] if 'Lexique' in i['title'] else [B('Gouvernance et Stratégies des Vergers, traité pratique',1999)] if 'Gouvernance et Strat' in i['title'] else []) for i in its}})
        if 'functions/suggestions' in u: pg.sug.append(json.loads(r.request.post_data)); return r.fulfill(json={'saved':len(pg.sug[-1]['items']),'ignored':0})
        if 'functions/hal-check' in u:
            if not hal: return r.fulfill(status=502,json={})
            its=json.loads(r.request.post_data)['items']; pg.hal.append(its); m={}
            for i in its:
                if i['title'].startswith('Gestion de la propriété'): m[i['k']]={'via':'title','candidates':[doc('hal-01000001','Gestion de la propriété potagère et organisations publiques de jardinage',2011,'ART',['Montclar','Cornoy','Valmont'])]}
                if i['title'].startswith('Fabrik'): m[i['k']]={'via':'title','candidates':[doc('hal-01000002',"Fabrik ou l'ironie de la planification et l'ultime paradoxe de la société à vapeur",2015,'ART',['Valmont'])]}
                if i['title'].startswith('Gouverner autrement'): m[i['k']]={'via':'error'}
            return r.fulfill(json={'matches':m})
        if 'functions/hal-notices' in u: return r.fulfill(json={'items':[{'halId':'hal-01000001','ok':True,'item':{'pubType':'journalArticle','doi':'10.1000/rfap.140.0677','issn':'0152-7401','publication':'RFAP','articleIssue':'140','authors':[{'firstName':'Hector','lastName':'Montclar'},{'firstName':'Pascal','lastName':'Cornoy'},{'firstName':'Jean-Philippe','lastName':'Valmont'}],'abstract':'Résumé <b>x</b>','tags':['a']}}]})
        if 'functions/public-suivi' in u: return r.fulfill(json={'items':[{'key':'AAAAAAAA','title':'Spéculations autour de l’OPA de la tondeuse sur la stratégie','date':'2008','itemType':'journalArticle','zoteroUrl':'https://www.zotero.org/users/1/items/AAAAAAAA','doi':''}]})
        if 'functions/zotero-import-items' in u:
            d=json.loads(r.request.post_data); pg.posts.append(d['items']); return r.fulfill(json={'results':[{'ok':True,'url':'https://www.zotero.org/users/1/items/BBBBBBBB'} for _ in d['items']]})
        if 'localhost' not in u: print('EXTERNE',u); return r.abort()
        r.continue_()
    pg.route('**/*',route); pg.goto(f'http://localhost:{P}/import.html'); pg.wait_for_timeout(400); return pg
def run(pg,t):
    pg.fill('#paste',t); pg.click('#analyse'); pg.wait_for_function("!document.getElementById('analyse').disabled",timeout=60000); pg.wait_for_timeout(200)
def ax(pg): pg.add_script_tag(content=axe); return pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+" "+v.nodes[0].target))')
try:
  with sync_playwright() as p:
    b=p.chromium.launch(); pg=page(b); v=ax(pg); chk('axe vide',v==[],v); pg.screenshot(path=OUT+'cv0.png')
    run(pg,CV2); print('   ',pg.inner_text('#load-status'),'|',pg.inner_text('#chips').replace('\n',' '),'|',len(pg.cr),'crossref')
    T=lambda s: pg.locator('#rows tr',has_text=s).first
    chk('23 lignes',pg.locator('#rows tr').count()==23); chk('vie privée : ni e-mail ni téléphone envoyés',not any('@exemple' in json.dumps(x) for x in pg.cr+pg.hal))
    t=T('Gestion de la propriété').inner_text(); chk('HAL reconnue','Reconnue dans HAL' in t and 'prénoms' in t and 'ISSN' in t,t); chk('cochée',T('Gestion de la propriété').locator('input').is_checked())
    t=T('Incertitude').inner_text(); chk('Crossref reconnue','Reconnue dans Crossref' in t and 'vol. 36, n° 203' in t.replace('\u00a0',' ') and 'Valmont Jean-Philippe' in t,t)
    t=T('Petit-déjeuner').inner_text(); chk('DOI faux retiré','mène à une autre publication' in t and 'À relire' in t,t); chk('non cochée',not T('Petit-déjeuner').locator('input').is_checked())
    t=T('Fabrik').inner_text(); chk('proche HAL','Proche dans HAL' in t,t); t=T('Spéculations').inner_text(); chk('doublon','Doublon' in t or 'proche' in t,t)
    chk('5 cochées',pg.text_content('#go')=='Importer 5 notices',pg.text_content('#go')); v=ax(pg); chk('axe aperçu',v==[],v); pg.locator('#card-preview').screenshot(path=OUT+'cv1.png')
    # relecture
    T('Fabrik').locator('button').click(); chk('formulaire',pg.locator('.edit-row').count()==1 and "Texte du CV" in pg.inner_text('.edit-row') and 'FNEGE 4' in pg.inner_text('.edit-row')); chk('focus Oui',pg.evaluate("document.activeElement.dataset.yes!=null") and 'Est-ce celle-ci' in pg.inner_text('.edit-row')); v=ax(pg); chk('axe relecture',v==[],v)
    pg.locator('.edit-row').screenshot(path=OUT+'cv2.png'); pg.locator('#card-settings').screenshot(path=OUT+'cv3.png')
    pg.fill('[data-e=articlePages]','217-225'); pg.select_option('[data-e=pubType]','bookSection'); chk('champs du chapitre',pg.locator('[data-e=bookTitle]').count()==1); pg.select_option('[data-e=pubType]','journalArticle'); pg.click('[data-ok]')
    t=T('Fabrik').inner_text(); chk('relue et cochée','Relue' in t and T('Fabrik').locator('input').is_checked(),t); chk('6 cochées',pg.text_content('#go')=='Importer 6 notices',pg.text_content('#go')); chk('ligne suivante ouverte',pg.locator('.edit-row').count()==1 and 'Fabrik' not in pg.inner_text('.edit-row')); pg.click('[data-cancel]')
    pg.click('#sel-ready'); chk('« sans signalement » ignore À relire',pg.text_content('#go')=='Importer 6 notices',pg.text_content('#go'))
    pg.click('#cv-skipped summary'); n=pg.locator('#cv-skipped li').count(); pg.locator('#cv-skipped li',has_text='Prix Exemple').locator('button').click(); chk('ligne ajoutée à la main',pg.locator('#rows tr').count()==25 and pg.locator('.edit-row').count()==1 and pg.locator('#cv-skipped li').count()==n-1); pg.click('[data-cancel]')
    # import
    pg.select_option('#declarant',index=1); pg.select_option('#optHal','yes'); pg.select_option('#optComms','no'); pg.click('#go'); pg.wait_for_selector('#card-report:not([hidden])'); it={x['title'][:12]:x for x in pg.posts[0]}
    chk('envoi de 6',len(pg.posts)==1 and len(it)==6,list(it)); d=it['Gestion de l']; chk('contenu HAL',d['authors'][0]=={'firstName':'Hector','lastName':'Montclar'} and d['issn']=='0152-7401' and 'HAL: hal-01000001' in d['extra'] and 'Import: CV' in d['extra'],d)
    d=it['Incertitude(']; chk('contenu Crossref',d['doi']=='10.1000/rfg.203.15-24' and [a['firstName'] for a in d['authors']]==['Véronique','Jean-Philippe','Audrey'] and d['language']=='' or d['language'],d); print('   ',d['articleVolume'],d['articleIssue'],d['issn'],d['language']); chk('Planifier ISSN + prénom',it['Planifier l’']['issn']=='1234-5679' and it['Planifier l’']['authors'][0]['firstName']=='Judith'); chk('Fabrik corrigé',it["Fabrik ou l'"]['articlePages']=='217-225',it["Fabrik ou l'"])
    chk('JS',pg.errs==[],pg.errs)
    # autres styles, HAL et Crossref en panne
    pg=page(b,375,hal=False,cross=False); run(pg,X); print('   ',pg.inner_text('#load-status'),'|',pg.inner_text('#chips').replace('\n',' '))
    chk('panne : rien de coché','sans réponse' in pg.inner_text('#rows') and pg.locator('#go').is_disabled()); chk('À regarder',pg.locator('#cv-skipped > ul li').count()==2); chk('375 déborde pas',pg.evaluate('document.documentElement.scrollWidth<=innerWidth')); v=ax(pg); chk('axe 375',v==[],v)
    pg.locator('[data-edit]').nth(14).click(); pg.screenshot(path=OUT+'cv375.png'); chk('375 relecture déborde pas',pg.evaluate('document.documentElement.scrollWidth<=innerWidth')); chk('JS 2',pg.errs==[],pg.errs)
    # --- lot 1 : liens cachés
    pg=page(b); H='<meta><style>p{color:red}</style><p><a href="https://doi.org/10.1000/rfg.203.15-24">Pervenche, V., Valmont, J.-Ph. &amp; Roncier, A. (2010).</a> Incertitude(s) et Jardinage(s).<br></p><p>Durand, M. (2020). Un autre titre assez long. Revue A, 1(1), 2-9. <a href="https://www.exemple.fr">voir</a><img src=x onerror="window.XSS=1"><script>window.XSS=2</script></p><p>Montclar, H. (2011). Gestion de la propriété potagère et organisations publiques de jardinage. Revue française d’administration publique, 140, p. 677–692.</p><ul><li><a href="https://hal.science/hal-01000001v1">HAL</a></li></ul>'
    PL='Pervenche, V., Valmont, J.-Ph. & Roncier, A. (2010). Incertitude(s) et Jardinage(s).\n\nDurand, M. (2020). Un autre titre assez long. Revue A, 1(1), 2-9. voir\n\nMontclar, H. (2011). Gestion de la propriété potagère et organisations publiques de jardinage. Revue française d’administration publique, 140, p. 677–692.\n\nHAL'
    pj='([h,t])=>{const d=new DataTransfer();if(h)d.setData("text/html",h);d.setData("text/plain",t);const a=document.getElementById("paste");a.focus();const e=new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true});a.dispatchEvent(e);return e.defaultPrevented}'
    ok=pg.evaluate(pj,[H,PL]); v=pg.input_value('#paste'); chk('liens ajoutés',ok and v.count('https://')==2 and '10.1000/rfg.203.15-24' in v.split('\n')[0] and v.split('\n')[4].endswith('https://hal.science/hal-01000001'),v); chk('message liens','2 lien(s)' in pg.inner_text('#paste-status')); chk('HTML collé inerte',pg.evaluate('window.XSS')is None)
    chk('collage sans lien : ordinaire',not pg.evaluate(pj,['<p>rien</p>','rien']) and not pg.evaluate(pj,['','texte']))
    # --- relecture enchaînée
    pg=page(b); run(pg,CV2); first=pg.locator('#rows tr').first.inner_text(); chk('À relire en premier','À relire' in first and pg.locator('#rows tr').nth(16).inner_text().count('À relire')==1 and 'À relire' not in pg.locator('#rows tr').nth(17).inner_text()); chk('bouton relire','17' in pg.text_content('#cv-review')); chk('ajouts surlignés',pg.locator('#rows mark').count()>=3)
    pg.click('#cv-review'); chk('première ouverte','Petit-déjeuner' in pg.inner_text('.edit-row') and '16 autre(s)' in pg.inner_text('.edit-row')); pg.fill('[data-e=title]',''); pg.click('[data-ok]'); chk('titre vide : on reste',pg.locator('.edit-row .status.err').count()==1 and 'Petit-déjeuner' in pg.inner_text('.edit-row')); v=ax(pg); chk('axe erreur',v==[],v); pg.locator('.edit-row').screenshot(path=OUT+'cv4.png')
    pg.fill('[data-e=title]','Petit-déjeuner corrigé'); pg.press('[data-e=title]','Enter'); chk('Entrée valide et enchaîne','Zorba' in pg.inner_text('.edit-row')); pg.click('[data-drop]'); chk('mise de côté, suivante','Fabrik' in pg.inner_text('.edit-row') and 'Mise de côté' in pg.inner_text('#rows'))
    pg.click('[data-cancel]'); pg.click('#sel-all'); chk('« Tout cocher » laisse la mise de côté',not T('Zorba').locator('input').is_checked()); pg.click('#sel-none'); T('Fabrik').locator('input[type=checkbox]').check()
    # --- reprise
    pg.reload(); pg.wait_for_timeout(500); chk('reprise proposée',pg.is_visible('#cv-draft') and '23 publication' in pg.inner_text('#cv-draft')); v=ax(pg); chk('axe reprise',v==[],v); pg.screenshot(path=OUT+'cv5.png'); n=len(pg.cr); pg.click('#cv-draft-go'); pg.wait_for_selector('#card-preview:not([hidden])'); pg.wait_for_timeout(200)
    chk('repris sans nouvelle recherche',len(pg.cr)==n and pg.locator('#rows tr').count()==23); chk('corrections gardées','Petit-déjeuner corrigé' in pg.inner_text('#rows') and 'Mise de côté' in pg.inner_text('#rows') and T('Fabrik').locator('input').is_checked() and pg.text_content('#go')=='Importer 1 notice',pg.text_content('#go'))
    pg.select_option('#declarant',index=1); pg.select_option('#optHal','yes'); pg.select_option('#optComms','no'); pg.click('#go'); pg.wait_for_selector('#card-report:not([hidden])'); chk('envoi de 1',len(pg.posts)==1 and len(pg.posts[0])==1)
    T('Lexique').locator('button').click(); pg.click('[data-ok]'); pg.click('[data-cancel]'); pg.click('#sel-all'); chk('importée jamais renvoyée','Importée' in T('Fabrik').inner_text() and not T('Fabrik').locator('input').is_checked())
    pg.reload(); pg.wait_for_timeout(500); chk('brouillon sans l’importée','22 publication' in pg.inner_text('#cv-draft'),pg.inner_text('#cv-draft')); pg.click('#cv-draft-drop'); pg.reload(); pg.wait_for_timeout(400); chk('effacé',pg.is_hidden('#cv-draft'))
    pg.evaluate("localStorage.setItem('larequoi.import.cv','{\"at\":1,\"rows\":[{}]}')"); pg.reload(); pg.wait_for_timeout(400); chk('brouillon abîmé ou ancien ignoré',pg.is_hidden('#cv-draft') and pg.evaluate("localStorage.getItem('larequoi.import.cv')")is None)
    # tout relire jusqu'au bout
    run(pg,X.split('CHAPITRES')[0]); pg.click('#cv-review')
    for _ in range(30):
        if pg.locator('.edit-row').count()==0: break
        pg.click('[data-ok]')
    chk('fin de relecture','Tout est relu' in pg.inner_text('#read-status') and pg.is_hidden('#cv-review') and pg.evaluate("document.activeElement.id")=='go',pg.evaluate("document.activeElement.id")); chk('JS lot 1',pg.errs==[],pg.errs)
    # bouton « Passer »
    pg=page(b); pg.evaluate('window.CROSSREF_GAP=300'); pg.fill('#paste',CV2); pg.click('#analyse'); pg.wait_for_selector('#cv-skip:not([hidden])'); pg.wait_for_timeout(900); pg.click('#cv-skip'); pg.wait_for_function("!document.getElementById('analyse').disabled",timeout=15000); chk('recherche passée',len(pg.cr)<8 and pg.locator('#rows tr').count()==23,len(pg.cr))
    # anciens formats inchangés, texte sans publication
    pg=page(b); run(pg,'@article{a, title={Un titre}, author={Dupont, Marie}, journal={R}, year={2024}}'); chk('BibTeX',pg.locator('#rows tr').count()==1 and pg.locator('[data-edit]').count()==0 and pg.locator('#cv-skipped').is_hidden() and not pg.cr)
    run(pg,'type;titre;auteurs;date\narticle;Titre CSV;Dupont, Marie;2024'); chk('CSV',pg.locator('#rows tr').count()==1 and not pg.cr); run(pg,'bonjour\ntout le monde'); chk('texte quelconque','non reconnu' in pg.inner_text('#load-status').replace('\u00a0',' '),pg.inner_text('#load-status')); chk('JS 3',pg.errs==[],pg.errs)
    # --- lot 2 : recherche de secours
    pg=page(b); run(pg,CV2); t=T('Sept œuvres').inner_text(); chk('OpenAlex reconnue','Reconnue dans OpenAlex' in t and T('Sept œuvres').locator('input').is_checked(),t); t=T('Introduction au Flip').inner_text(); chk('BnF reconnue','Reconnue dans le catalogue de la BnF' in t and 'ISBN' in t,t)
    t=T('L\'arrosage supérieur en transition').inner_text(); chk('services nommés','Non trouvée dans HAL, Crossref, OpenAlex' not in t and 'le catalogue de la BnF et Crossref' in t and 'Sans réponse : Sudoc' in t,t); chk('OpenAlex : ni livres ni reconnues',not any(w in x for x in pg.oa for w in ('Lexique','Gestion de la prop')),pg.oa); chk('livres groupés',len(pg.livres)==1 and all(set(i)=={'k','title','author'} for i in pg.livres[0]))
    T('On a tous quelque chose').locator('button').click(); c=pg.locator('.cand'); t=c.inner_text(); chk('question','Est-ce celle-ci' in t and 'Nous avons tous' in t and '2 propositions' in t and 'vol. 18' in t.replace('\u00a0',' '),t); chk('titre trouvé inerte',pg.evaluate('window.XSS')is None and '<img' not in t); v=ax(pg); chk('axe question',v==[],v); pg.locator('.edit-row').screenshot(path=OUT+'cv6.png')
    pg.click('[data-no]'); chk('Non : proposition suivante','Tous quelque chose en nous' in c.inner_text() and 'propositions' not in c.inner_text()); pg.click('[data-no]'); chk('plus de proposition : formulaire',pg.locator('.cand').count()==0 and pg.locator('.edit-row').count()==1 and pg.evaluate("document.activeElement.dataset.e")=='pubType'); pg.click('[data-cancel]')
    chk('autre édition annoncée','(2019, peut-être une autre édition)' in T('Lexique').inner_text(),T('Lexique').inner_text()); T('Lexique').locator('button').click(); t=pg.inner_text('.cand'); chk('livre proche','2019' in t and 'autre édition' in t and 'Valmont Jean-Philippe' in t and 'BnF' in t,t); pg.keyboard.press('Enter'); t=T('Lexique de gestion et jardinage').inner_text(); chk('Oui : complété, coché, suivante','Confirmée avec le catalogue de la BnF' in t and 'titre' in t and 'ISBN' not in t and T('Lexique de gestion et jardinage').locator('input').is_checked() and pg.locator('.edit-row').count()==1 and 'Texte du CV' in pg.inner_text('.edit-row') and 'Lexique' not in pg.inner_text('.edit-row'),t); pg.click('[data-cancel]')
    T('Vergers').locator('button').click(); pg.click('[data-yes]'); pg.wait_for_timeout(300); t=T('Vergers').inner_text(); chk('Oui : titre du CV gardé, sans le sous-titre collé','Confirmée avec' in t and 'traité pratique' not in t and 'titre' not in t.split('Confirmée')[1],t); T('Vergers').locator('input').uncheck(); pg.click('[data-cancel]')
    T('Fabrik').locator('button').click(); pg.click('[data-yes]'); pg.wait_for_timeout(300); t=T('Fabrik').inner_text(); chk('Oui sur HAL','Confirmée avec HAL' in t,t); pg.click('[data-cancel]')
    # complément d'une notice de Zotero
    t=T('Spéculations').inner_text(); chk('doublon à compléter','Déjà dans Zotero' in t and 'À compléter : numéro, pages' in t,t); chk('proposition',pg.is_visible('#cv-more') and '1 notice déjà' in pg.inner_text('#cv-more-text')); pg.locator('#card-go').screenshot(path=OUT+'cv7.png'); pg.click('#cv-more-go'); pg.wait_for_timeout(200)
    chk('envoi du complément',pg.sug==[{'from':'CV','items':[{'key':'AAAAAAAA','set':{'issue':'183','pages':'73-94'}}]}],pg.sug); chk('retour','1 notice envoyée' in pg.inner_text('#cv-more-status') and pg.is_hidden('#cv-more-go') and 'Compléments proposés' in T('Spéculations').inner_text())
    # bilan
    pg.locator('#card-bilan').scroll_into_view_if_needed(); t=pg.inner_text('#bilan'); print('   ',t.replace('\n',' | ')); chk('bilan avant import','23 publication' in t and '1 déjà dans Zotero' in t and '0 ajoutée' in t and '22 pas encore' in t,t)
    pg.select_option('#declarant',index=1); pg.select_option('#optHal','yes'); pg.select_option('#optComms','no'); pg.click('#go'); pg.wait_for_selector('#card-report:not([hidden])'); t=pg.inner_text('#bilan'); print('   ',t.replace('\n',' | ')); chk('bilan après import','7 ajoutée' in t and '15 pas encore' in t and pg.text_content('#bilan-num')=='VI.',t); v=ax(pg); chk('axe bilan',v==[],v); pg.click('#bilan-hal summary'); pg.locator('#card-bilan').screenshot(path=OUT+'cv8.png')
    with pg.expect_download() as d: pg.click('#bilan-dl')
    x=open(d.value.path(),encoding='utf-8').read(); n=int(re.search(r'\((\d+)\)',pg.text_content('#bilan-dl'))[1]); chk('fichier X2HAL',x.count('@')-x.count('M@n@')*2>=n and len(re.findall(r'^@(article|book)\{',x,re.M))==n and 'Gestion de la propri' not in x and 'Fabrik' not in x and x.count('isbn = {978-2-84769-600-4}')==1 and d.value.suggested_filename.startswith('x2hal-cv-'),(n,x[:900]))
    chk('JS lot 2',pg.errs==[],pg.errs)
    # quota OpenAlex épuisé, brouillon d'avant
    pg=page(b,375); pg.oaDown=True; run(pg,CV2); chk('OpenAlex refuse : on arrête',len(pg.oa)==5 and 'Sans réponse : OpenAlex' in pg.inner_text('#rows'),len(pg.oa)); T('Lexique').locator('button').click(); chk('375 question',pg.evaluate('document.documentElement.scrollWidth<=innerWidth')); v=ax(pg); chk('axe 375 question',v==[],v); pg.screenshot(path=OUT+'cv9.png'); pg.locator('#card-bilan').scroll_into_view_if_needed(); pg.screenshot(path=OUT+'cv10.png')
    pg.evaluate("(()=>{const d=JSON.parse(localStorage.getItem('larequoi.import.cv'));d.rows.forEach(x=>{delete x.cv.cands;delete x.cv.asked;delete x.cv.down;x.cv.near=null;x.cv.unchecked=false});localStorage.setItem('larequoi.import.cv',JSON.stringify(d))})()"); pg.reload(); pg.wait_for_timeout(400); pg.click('#cv-draft-go'); pg.wait_for_selector('#card-preview:not([hidden])'); pg.wait_for_timeout(200); chk('brouillon d’avant repris',pg.locator('#rows tr').count()==23 and 'Non trouvée dans HAL et Crossref' in pg.inner_text('#rows')); chk('JS brouillon',pg.errs==[],pg.errs)
    b.close()
finally: S.terminate()
print('TOTAL',sum(res),'/',len(res))
