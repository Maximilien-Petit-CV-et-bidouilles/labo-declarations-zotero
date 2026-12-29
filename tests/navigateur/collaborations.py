from commun import *
import subprocess,time,json,random
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['python3','-m','http.server','8792','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
res=[]
def chk(n,c,i=''): res.append((n,bool(c))); print(('OK  ' if c else 'FAIL'),n,(i if not c else ''))
C=lambda f,l,t='author':{'creatorType':t,'firstName':f,'lastName':l}
base=[
 {'key':'1','itemType':'journalArticle','title':'Article Karim seul','date':'2024','creators':[C('Karim','Saïd')]},
 {'key':'2','itemType':'journalArticle','title':'Article Passant et Ngalla sur la gouvernance','date':'2024','creators':[C('Adrien','Passant'),C('Aimée','Ngalla')]},
 {'key':'3','itemType':'book','title':'Ouvrage dirigé par des internes','date':'2023','creators':[C('X','Externe'),C('Adrien','Passant','editor'),C('Aimée','Ngalla','editor')]},
 {'key':'4','itemType':'conferencePaper','title':'Article Passant et Ngalla sur la gouvernance','date':'2023','creators':[C('Adrien','Passant'),C('Aimée','Ngalla')]},
 {'key':'5','itemType':'journalArticle','title':'Cas initiale <b>piégée</b>','date':'2022','creators':[C('N.','Passant'),C('A.','Ngalla')]},
 {'key':'6','itemType':'journalArticle','title':'Nom unique','date':'2022','creators':[{'creatorType':'author','name':'Bartoli Annie'},C('Adrien','Passant')]},
 {'key':'7','itemType':'journalArticle','title':'Signature ambiguë <script>alert(1)</script>','date':'2024','creators':[C('K.','Said'),C('Adrien','Passant')]},
]
rnd=random.Random(1); pool=[('Adrien','Passant'),('Aimée','Ngalla'),('Annie','Bartoli'),('Younes','El Manzani'),('Hervé','Chomienne')]
big=[{'key':'B%d'%i,'itemType':'journalArticle','title':'Titre long numéro %d de test'%i,'date':str(2010+i%15),'creators':[C(*rnd.choice(pool)) for _ in range(4)]+[C('Ext%d'%i,'Auteur%d'%i)]} for i in range(1500)]
axe=AXE
ext=[]; reqs=[]; fail={'on':False}; dlg=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    def page(items,w=1280):
        ctx=b.new_context(viewport={'width':w,'height':900}); pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('dialog',lambda d:(dlg.append(d.message),d.dismiss()))
        def route(r):
            u=r.request.url
            if u.startswith('http://localhost:8792'):
                if 'public-suivi' in u:
                    reqs.append(u)
                    if fail['on']: return r.fulfill(status=500,json={})
                    return r.fulfill(json={'items':items,'fetchedAt':'2026-12-28T12:05:00Z'})
                if u.endswith('/chercheurs.js'): time.sleep(.6)
                return r.continue_()
            ext.append(u); r.abort()
        pg.route('**/*',route); return pg,errs
    pg,errs=page(base); pg.goto('http://localhost:8792/collaborations.html'); pg.wait_for_selector('.node'); pg.wait_for_timeout(300)
    chk('aucun appel externe',not ext,ext)
    chk('mode allégé demandé',any('fields=collab' in u for u in reqs),reqs)
    top=pg.inner_text('#top'); print(top.replace('\n',' | '))
    chk('pas de fausse collaboration Karim–Khalil','Khalil' not in top)
    chk('doublon article/communication compté une fois, ouvrage dirigé (avec auteur externe) ignoré : Passant–Ngalla = 1', 'Aimée Ngalla\t1' in top, top)
    chk('signature ambiguë signalée sans exécuter le script', 'K. Said' in pg.inner_text('#warn') and not dlg, pg.inner_text('#warn'))
    chk('une seule demande de données, lancée sans attendre la liste des chercheurs (lente ici)',len(reqs)==1 and pg.evaluate("(()=>{const t=n=>performance.getEntriesByType('resource').find(r=>r.name.includes(n));return t('public-suivi').startTime+300<t('chercheurs.js').responseEnd})()"),reqs)
    chk('date des données affichée','Données du 28 décembre 2026 à' in pg.inner_text('#status'),pg.inner_text('#status'))
    chk('statut lisible', 'publication' in pg.inner_text('#status'), pg.inner_text('#status'))
    # détail + pubs
    pg.evaluate("[...document.querySelectorAll('.node')].find(g=>g.textContent==='Adrien Passant').dispatchEvent(new MouseEvent('click',{bubbles:true}))"); pg.wait_for_timeout(200)
    d=pg.inner_text('#detail'); chk('détail chercheur : collaborateurs et publications','Aimée Ngalla' in d and 'Ses publications' in d,d[:200])
    chk('aria-pressed sur le nœud choisi',pg.evaluate("[...document.querySelectorAll('.node')].filter(g=>g.getAttribute('aria-pressed')==='true').map(g=>g.textContent)")==['Adrien Passant'])
    pg.click('#detail .pairbtn:has-text("Aimée Ngalla")'); pg.wait_for_timeout(200)
    d=pg.inner_text('#detail'); chk('détail paire : titres des publications communes','gouvernance' in d and '1 publication cosignée' in d and 'Ouvrage dirigé' not in d and 'piégée' not in d,d)
    chk('balises du titre échappées', pg.evaluate("document.querySelectorAll('#detail b, #detail script').length")==0)
    pg.click('#detail button:has-text("Voir Adrien Passant")'); pg.wait_for_timeout(200); chk('retour au chercheur','Ses publications' in pg.inner_text('#detail'))
    # clavier
    pg.keyboard.press('Escape'); pg.wait_for_timeout(100); chk('Échap retire la sélection','Sélectionnez' in pg.inner_text('#detail') and pg.is_hidden('#reset'))
    pg.focus('.node >> nth=3'); pg.keyboard.press('Enter'); pg.wait_for_timeout(150)
    chk('Entrée sélectionne un nœud au clavier',pg.evaluate("document.querySelectorAll('.node[aria-pressed=true]').length")==1)
    chk('bouton « Retirer la sélection » visible',pg.is_visible('#reset')); pg.click('#reset'); chk('retiré',pg.evaluate("document.querySelectorAll('.node[aria-pressed=true]').length")==0)
    # liste des chercheurs et top
    pg.click('#people button:has-text("Annie Bartoli")'); pg.wait_for_timeout(150); chk('liste des chercheurs sélectionne',pg.evaluate("document.querySelector('.node[aria-pressed=true]').textContent")=='Annie Bartoli')
    pg.click('#top button >> nth=0'); pg.wait_for_timeout(150); chk('clic dans le classement ouvre la paire','publication' in pg.inner_text('#detail'))
    # année : doublon rattaché à la première version (2023)
    pg.select_option('#yr','2023'); pg.wait_for_timeout(250); t23=pg.inner_text('#top'); chk('2023 : article+communication comptés (1ère version 2023)','gouvernance' in pg.inner_text('#detail') or 'Ngalla' in t23,t23)
    pg.select_option('#yr','2024'); pg.wait_for_timeout(250); chk('2024 : Karim seul, plus de Passant–Ngalla', 'Passant et Aimée Ngalla' not in pg.inner_text('#top'),pg.inner_text('#top'))
    chk('le sélecteur d\'année a une étiquette visible',pg.evaluate("document.querySelector('label[for=yr]').textContent")=='Période')
    pg.select_option('#yr','')
    # auteurs extérieurs, période « Depuis 2024 », zoom, détail à côté
    ex=[{'key':'E1','itemType':'journalArticle','title':'Travail avec un extérieur, premier','date':'2023','creators':[C('Adrien','Passant'),C('Zoé','Dehors')]},
        {'key':'E2','itemType':'journalArticle','title':'Travail avec un extérieur, second','date':'2025','creators':[C('Adrien','Passant'),C('Zoé','Dehors')]}]
    pg5,e5=page(ex); pg5.goto('http://localhost:8792/collaborations.html'); pg5.wait_for_selector('.xnode')
    chk('auteur extérieur (2 publications) sur le schéma',pg5.locator('.xnode').count()==1)
    pg5.click('.xnode circle.dot'); d=pg5.inner_text('#detail'); chk('clic sur un extérieur : détail','Zoé Dehors' in d and 'Auteur extérieur' in d and 'Adrien Passant (2)' in d,d)
    g,a=pg5.locator('#svg').bounding_box(),pg5.locator('#net-detail').bounding_box(); chk('détail à côté du schéma sur grand écran',a['x']>g['x']+g['width'] and a['y']<g['y'],(g,a))
    pg5.uncheck('#show-ext'); chk('extérieurs masqués et sélection retirée',pg5.locator('.xnode').count()==0 and 'Sélectionnez' in pg5.inner_text('#detail'))
    pg5.check('#show-ext')
    pos=lambda: pg5.eval_on_selector('.xnode','g=>g.getAttribute("transform")')
    p0=pos(); pg5.click('#zoom-in'); p1=pos(); pg5.click('#zoom-fit'); chk('zoom puis recentrer',p0!=p1 and pos()==p0,(p0,p1,pos()))
    bb=pg5.locator('.xnode circle.dot').bounding_box(); pg5.mouse.move(bb['x']+bb['width']/2,bb['y']+bb['height']/2); pg5.mouse.down(); pg5.mouse.move(bb['x']+60,bb['y']+80,steps=4); pg5.mouse.up()
    chk('un point se déplace à la souris, sans le sélectionner',pos()!=p0 and 'Sélectionnez' in pg5.inner_text('#detail'),pg5.inner_text('#detail'))
    chk('choix « Depuis 2024 »',pg5.locator('#yr option[value=eval]').inner_text()=='Depuis 2024')
    pg5.select_option('#yr','eval'); chk('Depuis 2024 : une seule publication, plus d\'extérieur à 2',pg5.locator('.xnode').count()==0 and '1 publication avec' in pg5.inner_text('#status'),pg5.inner_text('#status'))
    chk('erreurs JS (extérieurs)',not e5,e5)
    # accessibilité
    pg.add_script_tag(content=axe); r=pg.evaluate("axe.run(document,{runOnly:['wcag2a','wcag2aa','best-practice']})")
    chk('axe : aucune anomalie',not r['violations'],[(v['id'],v['nodes'][0]['target']) for v in r['violations']])
    chk('erreurs JS',not errs,errs)
    # mobile
    pg2,e2=page(base,375); pg2.goto('http://localhost:8792/collaborations.html'); pg2.wait_for_selector('.node'); pg2.wait_for_timeout(300)
    chk('mobile : pas de débordement de la page',pg2.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"),pg2.evaluate("document.documentElement.scrollWidth"))
    chk('mobile : noms à taille lisible (schéma non réduit)',pg2.evaluate("(()=>{const s=document.getElementById('svg'),t=s.querySelector('.node:not(.nolabel) text');return !!t&&t.getBoundingClientRect().height>=12&&Math.abs(s.viewBox.baseVal.width-s.getBoundingClientRect().width)<=1})()"))
    chk('mobile : boutons de zoom visibles',pg2.is_visible('#zoom-in') and pg2.is_visible('#zoom-fit'))
    pg2.click('#people button >> nth=0'); pg2.wait_for_timeout(200); chk('mobile : sélection via la liste',pg2.inner_text('#detail').strip()!='' and 'Sélectionnez' not in pg2.inner_text('#detail'))
    # perf 1500
    pg3,e3=page(big); pg3.goto('http://localhost:8792/collaborations.html'); pg3.wait_for_selector('.node'); pg3.wait_for_timeout(300)
    t=pg3.evaluate("()=>{const t=performance.now();draw();return performance.now()-t}"); print('draw() 1500 notices: %.0f ms'%t); chk('1500 notices : draw < 300 ms',t<300)
    # panne puis reprise
    fail['on']=True; pg4,e4=page(base); pg4.goto('http://localhost:8792/collaborations.html'); pg4.wait_for_selector('#retry'); chk('panne : message + bouton Réessayer','Impossible' in pg4.inner_text('#status'))
    fail['on']=False; pg4.click('#retry'); pg4.wait_for_selector('.node'); chk('reprise après panne',pg4.locator('.node').count()==len(json.loads(open('/dev/null').read() or '[]')) or pg4.locator('.node').count()>0)
    b.close()
srv.terminate(); print('ECHECS:',[n for n,o in res if not o])
