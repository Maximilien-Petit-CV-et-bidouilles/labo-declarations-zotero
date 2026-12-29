# Page CV : classement par type, une seule écriture du nom, thèses dirigées, version anglaise, Word (données inventées)
from commun import *
import subprocess,time,json,zipfile,re
from playwright.sync_api import sync_playwright
U='http://localhost:8831'
srv=subprocess.Popen(['python3','-m','http.server','8831','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
res=[]
def ok(c,m,i=''): res.append((m,bool(c))); print(('OK  ' if c else 'FAIL'),m,'' if c else i)
sp=lambda t:t.replace('\u00a0',' ')
LAB="const CHERCHEURS=[{nom:'Zoé Aït Morel',idref:'https://www.idref.fr/111111111'},{nom:'Jean Fictif-Test',idref:''},{nom:'Ana Durand',idref:'https://www.idref.fr/222222222'}];"
a=lambda f,l,t='author':{'creatorType':t,'firstName':f,'lastName':l}
def it(k,ty,ti,d,cr,**o): return {**{'key':k,'itemType':ty,'title':ti,'date':d,'creators':cr,'tags':[],'halId':''},**o}
Z=a('Zoé','Aït Morel')
ITEMS=[it('A1','conferencePaper','Une communication','2024-06-12',[Z],conferenceName='Colloque inventé',place='Lyon, France'),
 it('A2','journalArticle','Un article récent','2025',[a('Ana','Durand'),a('Zoé Aït','Morel')],publicationTitle='Revue inventée',volume='4',issue='2',pages='1-9',doi='10.1234/abc'),
 it('A3','journalArticle','Un article ancien <img src=x onerror=window.XSS=1>','2020',[a('Zoe','Ait Morel')],publicationTitle='Revue inventée'),
 it('A4','bookSection','Un chapitre','2023',[Z],bookTitle='Le livre inventé',publisher='Test'),
 it('A5','book','Un ouvrage','2022',[Z],publisher='Test'),
 it('A6','book','Un ouvrage dirigé','2021',[a('Zoé','Aït Morel','editor'),a('Ana','Durand','editor')],publisher='Test'),
 it('A7','bookSection','Chapitre d’un autre','2021',[a('Ana','Durand'),a('Zoé','Aït Morel','editor')],bookTitle='Un ouvrage dirigé'),
 it('A8','journalArticle','Un article de Jean','2024',[a('Jean Fictif','Test')],publicationTitle='R'),
 it('T1','journalArticle','Le contrôle de la gestion dans les hôpitaux','10/2019',[a('Ana','Durand')],publicationTitle='Revue des essais',volume='7',issue='3',pages='10-20',doi='10.1234/tr'),
 it('T2','journalArticle','The control of management in the hospitals','2019',[a('Ana','Durand')],publicationTitle='Revue des essais',volume='7',issue='3',pages='10–20'),
 it('T3','journalArticle','El control de la gestión en los hospitales','2019',[a('Ana','Durand')],publicationTitle='Revue des essais',volume='7',issue='3',pages='10-20'),
 it('T4','journalArticle','Le mot de la rédaction et des auteurs','2018',[a('Ana','Durand')],publicationTitle='Revue des essais',pages='1-2'),
 it('T5','journalArticle','The introduction to the special issue','2018',[a('Ana','Durand')],publicationTitle='Revue des essais',pages='3-9'),
 it('T6','bookSection','Un chapitre dirigé','2017',[a('Ana','Durand'),a('Jean-Paul','Test'),a('Eva','Essai','editor'),a('Léo','Essai','editor')],bookTitle='Un livre',publisher='Éditeur',pages='5-9'),
 it('T7','conferencePaper','Un exposé','2016-03-04',[a('Ana','Durand')],conferenceName='Colloque',place='Lyon, France'),
 it('T8','journalArticle','Les potagers et la gestion des villes','2015',[a('Ana','Durand')],publicationTitle='Revue des deux',doi='10.1234/un'),
 it('T9','journalArticle','The gardens and the management of the towns','2015',[a('Ana','Durand')],publicationTitle='Revue des deux',doi='10.1234/deux')]
def th(i,ti,st,y,s,dirs): return {'id':i,'title':ti,'status':st,'year':y,'start':s,'author':{'nom':'Doctorante','prenom':'Eva'},'directors':dirs,'etab':'université Test','school':'','lab':'oui','labName':''}
M={'ppn':'111111111','nom':'Ait Morel','prenom':'Zoé'}; D={'ppn':'222222222','nom':'Durand','prenom':'Ana'}
TH=[th('2023ABCD1234','Thèse soutenue <b>x</b>','soutenue',2023,2019,[M,D]),th('s123456','Thèse en cours','enCours',0,2024,[M]),th('s999999','Thèse d’une autre','enCours',0,2024,[D])]
S={'th':'ok','n':0}
with sync_playwright() as p:
    b=p.chromium.launch()
    def page(w=1280,state=None):
        cx=b.new_context(viewport={'width':w,'height':900},accept_downloads=True); pg=cx.new_page(); pg.errs=[]; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
        if state: pg.add_init_script("if(!localStorage.getItem('cv.v4'))localStorage.setItem('cv.v4',%s)"%json.dumps(json.dumps(state)))
        def route(r):
            u=r.request.url
            if u.endswith('/chercheurs.js'): return r.fulfill(body=LAB,content_type='application/javascript')
            if 'public-suivi' in u: return r.fulfill(json={'items':ITEMS})
            if 'functions/theses' in u:
                S['n']+=1; return r.fulfill(json={'at':'2026-12-28T00:00:00Z','theses':TH,'complete':True}) if S['th']=='ok' else r.fulfill(status=502,json={})
            if not u.startswith(U): return r.abort()
            return r.continue_()
        pg.route('**/*',route); pg.goto(U+'/cv.html'); pg.wait_for_timeout(500); return pg
    H=lambda pg,s='h4':pg.evaluate("s=>[...document.querySelectorAll('#cv '+s)].map(e=>e.textContent)",s)
    def axe(pg): pg.add_script_tag(content=AXE); return [v['id'] for v in pg.evaluate("axe.run(document,{runOnly:['wcag2a','wcag2aa']})")['violations']]
    pg=page(); ok(S['n']==0 and pg.is_hidden('#thBox') and pg.is_hidden('#name-hint'),'aucun chercheur : thèses non demandées'); pg.select_option('#who','Zoé Aït Morel'); pg.wait_for_timeout(500)
    ok(H(pg)==['Articles','Ouvrages','Chapitres d’ouvrages','Communications','Thèses soutenues','Thèses en cours'],'rubriques par type',H(pg)); t=sp(pg.inner_text('#cv'))
    ok(t.count('Aït Morel Zoé')==5 and 'Ait Morel Zoe' not in t and 'Morel Zoé Aït' not in t,'nom écrit d’une seule façon',t); h=sp(pg.inner_text('#name-hint')); ok('« Aït Morel Zoé »' in h and 'Ait Morel Zoe' in h,'nom retenu annoncé',h)
    pg.uncheck('#oneName'); t2=sp(pg.inner_text('#cv')); ok('Ait Morel Zoe' in t2 and 'Morel Zoé Aït' in t2,'option décochée : écritures de Zotero'); pg.check('#oneName')
    ok('Doctorante Eva (2023). Thèse soutenue <b>x</b>. Université test. Codirection avec Ana Durand.' in t or 'Université Test. Codirection avec Ana Durand.' in t,'thèse soutenue, codirection',t[-400:]); ok('(depuis 2024)' in t and 'Thèse d’une autre' not in t,'thèse en cours, seulement les siennes'); ok(pg.evaluate('window.XSS')is None and pg.locator('#cv b b,#cv img').count()==0,'textes jamais interprétés')
    pg.check('#withEditor'); ok('Directions d’ouvrages' in H(pg) and '(dir.)' in pg.inner_text('#cv') and 'Chapitre d’un autre' not in pg.inner_text('#cv'),'direction d’ouvrage à part ; chapitre d’un autre non repris',H(pg))
    pg.locator('#thSel li',has_text='Thèse en cours').locator('input').uncheck(); ok('Thèses en cours' not in H(pg) and '1 thèse(s) sur 2' in pg.inner_text('#th-status'),'thèse décochée'); pg.click('#pub-none'); pg.click('#pub-all'); ok('Thèses en cours' not in H(pg) and 'Articles' in H(pg),'« Tout cocher » ne touche pas aux thèses')
    pg.fill('#yearMin','2024'); ok('Thèses soutenues' not in H(pg) and 'Une communication' in pg.inner_text('#cv'),'années appliquées aux thèses soutenues'); pg.fill('#yearMin','')
    pg.select_option('#group','none'); ok(H(pg)==['Thèses soutenues'] and pg.locator('#pubSel .grp').count()==0,'une seule liste au choix',H(pg)); pg.select_option('#group','type')
    ok(not axe(pg),'axe, français',axe(pg)); pg.fill('#t-presentation','Bonjour'); 
    # anglais
    pg.select_option('#lang','en'); t=sp(pg.inner_text('#cv')); ok(H(pg,'h3')==['Main research outputs','PhD supervision'] and 'Edited books' in H(pg) and 'Bonjour' not in t and pg.get_attribute('#cv','lang')=='en' and pg.is_visible('#lang-hint') and pg.input_value('#t-presentation')=='','titres anglais, textes français non mélangés',H(pg,'h3'))
    ok('(Eds.)' in t and 'In Le livre' in t and 'no. 2' in t and 'DOI: 10.1234' in t and '12 June 2024' in t and 'Co-supervised with Ana Durand' in t and 'Dans :' not in t and 'n° ' not in t,'citations en anglais',t)
    pg.fill('#t-presentation','Hello'); ok(H(pg,'h3')[0]=='Profile','rubrique anglaise remplie'); ok(not axe(pg),'axe, anglais'); pg.screenshot(path=OUT+'cv_en.png',full_page=True)
    with pg.expect_download() as d: pg.click('#export-docx')
    x=zipfile.ZipFile(d.value.path()).read('word/document.xml').decode(); tx=re.sub('<[^>]+>',' ',x); ok(d.value.suggested_filename.endswith('-en.docx') and all(k in tx for k in ('Hello','Journal articles','PhD supervision','Co-supervised with')) and 'Heading3' in x and 'Bonjour' not in tx,'Word anglais, mêmes rubriques',tx[:500])
    with pg.expect_download() as d: pg.click('#txt-save')
    j=json.load(open(d.value.path())); ok(j['texts']['presentation']=='Bonjour' and j['textsEn']['presentation']=='Hello','fichier de textes : deux langues'); pg.wait_for_timeout(400)
    pg.reload(); pg.wait_for_timeout(600); ok(pg.input_value('#lang')=='en' and pg.input_value('#t-presentation')=='Hello','choix gardés'); pg.select_option('#lang','fr'); ok(pg.input_value('#t-presentation')=='Bonjour' and H(pg,'h3')[0]=='Présentation','retour au français')
    pg.set_input_files('#txt-file',{'name':'v.json','mimeType':'application/json','buffer':json.dumps({'cv':'larequoi','texts':{'presentation':'Ancien'}}).encode()}); pg.wait_for_timeout(200); ok(pg.input_value('#t-presentation')=='Ancien','ancien fichier de textes accepté')
    with pg.expect_download() as d: pg.click('#export-docx')
    x=zipfile.ZipFile(d.value.path()).read('word/document.xml').decode(); ok('Direction de thèses' in x and 'Articles' in x and not d.value.suggested_filename.endswith('-en.docx'),'Word français')
    pg.select_option('#who','Jean Fictif-Test'); pg.wait_for_timeout(200); ok('Fictif-Test Jean' in pg.inner_text('#cv') and 'IdRef' in pg.inner_text('#th-status'),'nom composé mal coupé ; pas d’IdRef : dit',pg.inner_text('#cv')); n=S['n']
    pg.select_option('#who','__other'); pg.fill('#whoOther','Ana Durand'); pg.wait_for_timeout(200); ok(pg.is_hidden('#thBox') and 'Durand Ana' in pg.inner_text('#cv') and S['n']==n,'saisie libre : pas de thèses'); ok(not pg.errs,'aucune erreur JS',pg.errs); pg.close()
    # traductions, APA, une fiche par personne
    pg=page(); L=lambda:[sp(x) for x in pg.evaluate("[...document.querySelectorAll('#cv li')].map(e=>e.textContent)")]; pg.fill('#t-titles','Écrit avant de choisir'); pg.select_option('#who','Ana Durand'); pg.wait_for_timeout(400); l=[x for x in L() if 'Revue des essais' in x]
    ok(len(l)==3 and 'Le contrôle de la gestion' in l[0] and 'Également paru en anglais et en espagnol. DOI' in l[0] and not any('Également' in x for x in l[1:]),'traductions regroupées ; éditoriaux voisins laissés séparés',l)
    deux=[x for x in L() if 'Revue des deux' in x]; ok(len(deux)==2 and not any('Également' in x for x in deux),'deux langues mais deux DOI : deux publications',deux)
    ok('Écrit avant de choisir' in pg.inner_text('#cv'),'textes écrits avant le choix : suivent la première personne'); n0=pg.inner_text('#pub-status')
    pg.click('[data-split]'); ok(sum('hôpitaux' in x or 'hospitals' in x or 'hospitales' in x for x in L())==3 and pg.evaluate("document.activeElement.dataset.join!=null"),'séparer',L()); pg.click('[data-join]'); ok(pg.inner_text('#pub-status')==n0 and pg.locator('[data-split]').count()==1,'regrouper à nouveau')
    pg.locator('#pubSel li',has_text='hôpitaux').locator('input').uncheck(); ok(not any('hosp' in x or 'hôpit' in x for x in L()),'décocher une ligne retire toutes ses versions'); pg.uncheck('#merge'); ok(pg.locator('#pubSel li.off').count()==3,'… même sans regroupement'); pg.check('#merge'); pg.click('#pub-all')
    pg.select_option('#refStyle','apa'); t='\n'.join(L()); ok('Durand, A. (2019). Le contrôle de la gestion dans les hôpitaux. Revue des essais, 7(3), 10–20. Également paru en anglais et en espagnol. https://doi.org/10.1234/tr' in t,'APA français, article',t); ok('Durand, A. et Test, J.-P. (2017). Un chapitre dirigé. Dans E. Essai et L. Essai (dir.), Un livre (p. 5–9). Éditeur.' in t and 'Durand, A. (2016, 4 mars). Un exposé [Communication]. Colloque, Lyon, France.' in t and 'Doctorante, E. (depuis 2024). Thèse d’une autre [Thèse de doctorat en cours, Université Test].' in t,'APA français, chapitre, communication, thèse',t)
    ok(not axe(pg),'axe, APA',axe(pg)); pg.select_option('#lang','en'); t='\n'.join(L()); ok('Durand, A., & Test, J.-P. (2017). Un chapitre dirigé. In E. Essai & L. Essai (Eds.), Un livre (pp. 5–9). Éditeur.' in t and '(2016, March 4). Un exposé [Conference paper].' in t and 'Also published in English and in Spanish.' in t,'APA anglais',t); pg.select_option('#lang','fr')
    with pg.expect_download() as d: pg.click('#export-docx')
    x=re.sub('<[^>]+>','',zipfile.ZipFile(d.value.path()).read('word/document.xml').decode()); ok('Également paru en anglais et en espagnol' in x and 'Durand, A. et Test, J.-P.' in x,'Word : même contenu')
    pg.fill('#cvContact','ana@exemple.fr'); pg.fill('#cvName','Dr Ana Durand'); pg.select_option('#who','Zoé Aït Morel'); pg.wait_for_timeout(300); c=pg.inner_text('#cv'); ok('ana@exemple.fr' not in c and 'Écrit avant' not in c and 'Zoé Aït Morel' in c and pg.input_value('#cvContact')=='' and pg.input_value('#cvName')=='Zoé Aït Morel','autre personne : rien de la précédente',c[:300])
    pg.fill('#t-titles','Texte de Zoé'); pg.wait_for_timeout(400); pg.reload(); pg.wait_for_timeout(600); ok('Texte de Zoé' in pg.inner_text('#cv'),'gardé après rechargement'); pg.select_option('#who','Ana Durand'); c=pg.inner_text('#cv'); ok('ana@exemple.fr' in c and 'Dr Ana Durand' in c and 'Écrit avant' in c and 'Texte de Zoé' not in c,'retour : ses textes sont là',c[:300])
    f={'name':'v.json','mimeType':'application/json','buffer':json.dumps({'cv':'larequoi','who':'Zoé Aït Morel','texts':{'titles':'De Zoé'}}).encode()}; said=[]; pg.once('dialog',lambda d:(said.append(d.message),d.dismiss())); pg.set_input_files('#txt-file',f); pg.wait_for_timeout(200); ok('Zoé Aït Morel' in (said or [''])[0] and pg.input_value('#t-titles')=='Écrit avant de choisir','fichier d’une autre personne : demande avant')
    pg.once('dialog',lambda d:d.accept()); pg.click('#txt-clear'); ok(pg.input_value('#t-titles')=='' and pg.input_value('#cvContact')=='','vider les textes'); pg.select_option('#who','Zoé Aït Morel'); ok(pg.input_value('#t-titles')=='Texte de Zoé','… sans toucher aux autres'); ok(not pg.errs,'aucune erreur JS (fiches)',pg.errs); pg.close()
    S['th']='ko'; pg=page(state={'who':'Zoé Aït Morel','name':'Zoé','texts':{'titles':'Texte gardé'},'types':['journalArticle'],'excluded':{'Zoé Aït Morel':['A3']}}); pg.wait_for_timeout(600); t=pg.inner_text('#cv'); ok('Texte gardé' in t and 'ancien' not in t and 'Un article récent' in t,'réglages d’avant la mise à jour repris',t); pg.select_option('#who','Ana Durand'); ok('Texte gardé' not in pg.inner_text('#cv'),'… pour la seule personne alors choisie'); pg.select_option('#who','Zoé Aït Morel'); pg.wait_for_timeout(300); ok('ne répond pas' in pg.inner_text('#th-status') and 'Direction de thèses' not in H(pg,'h3'),'theses.fr en panne : dit, CV intact')
    n=S['n']; pg.fill('#yearMax','2030'); pg.wait_for_timeout(400); ok(S['n']==n,'après une panne, pas de nouvelle demande sans clic')
    S['th']='ok'; pg.click('#th-retry'); pg.wait_for_timeout(500); ok('Direction de thèses' in H(pg,'h3'),'réessayer'); ok(not pg.errs,'aucune erreur JS (panne)',pg.errs); pg.close()
    for w in (375,320):
        pg=page(w); pg.select_option('#who','Zoé Aït Morel'); pg.wait_for_timeout(500); ok(pg.evaluate('document.documentElement.scrollWidth<=innerWidth') and not pg.errs and not axe(pg),'%d px'%w); pg.locator('#thBox').scroll_into_view_if_needed(); pg.screenshot(path=OUT+'cv%d.png'%w); pg.close()
srv.terminate(); print('ECHECS:',[m for m,c in res if not c])
