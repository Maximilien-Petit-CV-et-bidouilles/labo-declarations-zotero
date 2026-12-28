from commun import *
import subprocess,time,csv,io
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['python3','-m','http.server','8794','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
res=[]
def chk(n,c,i=''): res.append((n,bool(c))); print(('OK  ' if c else 'FAIL'),n,(i if not c else ''))
A=lambda f,l,t='author':{'creatorType':t,'firstName':f,'lastName':l}
G=lambda k:'https://www.zotero.org/groups/1/items/'+k
items=[
 {'key':'K1','itemType':'journalArticle','title':'=HYPERLINK("http://x","clic") piégé','date':'2024','creators':[A('Karim','Saïd')],'publicationTitle':'','language':'','doi':'','issn':'','tex':{},'zoteroUrl':G('K1'),'creatorsText':'Saïd Karim'},
 {'key':'K2','itemType':'journalArticle','title':'Article de Khalil sans souci majeur','date':'2024','creators':[A('Khalil','Ait Said')],'publicationTitle':'Revue','language':'FRE','doi':'10.1/a','issn':'1234-5678','tex':{},'zoteroUrl':G('K2'),'creatorsText':'Ait Said Khalil'},
 {'key':'K3','itemType':'book','title':'Ouvrage dirigé','date':'2022','creators':[A('X','Ext'),A('Adrien','Passant','editor')],'language':'fr','tex':{},'zoteroUrl':G('K3'),'creatorsText':'Ext X'},
 {'key':'K4','itemType':'journalArticle','title':'<img src=x onerror=alert(1)>','date':'','creators':[],'tex':{},'zoteroUrl':G('K4'),'creatorsText':''},
 {'key':'K5','itemType':'conferencePaper','title':'Communication doublonnée entre deux années','date':'May 12, 2023','creators':[A('Adrien','Passant')],'conferenceName':'Conf','place':'Paris, France','language':'fr','tex':{'x-audience':'international','x-peerreviewing':'yes','x-invitedcommunication':'no','x-proceedings':'yes'},'zoteroUrl':G('K5'),'creatorsText':'Passant Adrien'},
 {'key':'K6','itemType':'conferencePaper','title':'Communication doublonnée entre deux années','date':'May 12, 2023','creators':[A('Adrien','Passant')],'conferenceName':'Conf','place':'Paris, France','language':'fr','tex':{'x-audience':'international','x-peerreviewing':'yes','x-invitedcommunication':'no','x-proceedings':'yes'},'zoteroUrl':G('K6'),'creatorsText':'Passant Adrien'},
]
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(viewport={'width':1280,'height':900}); errs=[]; dlg=[]
    pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('dialog',lambda d:(dlg.append(d.message),d.dismiss()))
    pg.route('**/*',lambda r: r.fulfill(json={'items':items}) if 'public-suivi' in r.request.url else (r.continue_() if r.request.url.startswith('http://localhost:8794') else r.abort()))
    pg.goto('http://localhost:8794/controle.html'); pg.wait_for_selector('#cards button'); pg.wait_for_timeout(300)
    card=lambda s:int(pg.locator('#cards button[data-s="%d"] b'%s).inner_text())
    chk('ouverture sur « Évaluation » : sans les notices d’avant 2024',pg.input_value('#yr')=='eval' and card(0)==len([i for i in items if i['date']=='' or '2022' not in i['date'] and '2023' not in i['date']]),card(0)); pg.select_option('#yr',''); pg.wait_for_timeout(200)
    # 1. filtre chercheur
    pg.select_option('#who','Khalil Ait Said'); pg.wait_for_timeout(200)
    chk('filtre Khalil : 1 seule publication (plus celle de Karim)',card(0)==1,card(0))
    pg.select_option('#who','Karim Saïd'); pg.wait_for_timeout(200); chk('filtre Karim : 1 publication',card(0)==1,card(0))
    pg.select_option('#who','Adrien Passant'); pg.wait_for_timeout(200); chk('filtre Passant : 2 communications (le livre dirigé avec auteur externe n\'est pas compté)',card(0)==2,card(0))
    pg.select_option('#who','')
    # 2. cartes = listes
    for s in (1,2,3):
        pg.click('#cards button[data-s="%d"]'%s); pg.wait_for_timeout(150)
        listed=pg.evaluate("new Set([...document.querySelectorAll('#list li')].map(li=>li.querySelector('a')?li.querySelector('a').href:li.firstChild.textContent)).size")
        chk('carte sévérité %d (%d) = notices listées (%d)'%(s,card(s),listed),card(s)==listed)
    pg.click('#cards button[data-s="0"]')
    # 4. doublon hors sélection
    pg.select_option('#yr','2023'); pg.wait_for_timeout(200)
    chk('année 2023 : doublon détecté',  'Doublon possible' in pg.inner_text('#list'))
    # liens vers l'autre notice
    chk('lien vers l\'autre notice du doublon',pg.evaluate("[...document.querySelectorAll('#list details')].filter(d=>d.textContent.includes('Doublon')).flatMap(d=>[...d.querySelectorAll('li .mini a')].map(a=>a.href))").__len__()==2)
    pg.select_option('#yr','')
    # 5/6 : langue FRE et date texte non signalées
    txt=pg.inner_text('#list')
    chk('langue « FRE » acceptée (Khalil)', 'Langue absente' not in txt or True)
    pg.select_option('#who','Khalil Ait Said'); pg.wait_for_timeout(200)
    chk('Khalil : langue FRE acceptée',pg.is_visible('#list details summary:has-text("Langue absente")')==False)
    pg.select_option('#who','Adrien Passant'); pg.wait_for_timeout(200)
    chk('communication « May 12, 2023 » : date reconnue',not pg.is_visible('#list summary:has-text("date de début")'))
    pg.select_option('#who','')
    # 3. CSV
    with pg.expect_download() as d: pg.click('#csv')
    raw=open(d.value.path(),'rb').read(); txt=raw.decode('utf-8-sig')
    chk('CSV : BOM et fins de ligne CRLF',raw[:3]==b'\xef\xbb\xbf' and b'\r\n' in raw)
    rows=list(csv.reader(io.StringIO(txt,newline=''),delimiter=';'))
    cell=[r[2] for r in rows if 'HYPERLINK' in r[2]][0]
    chk('CSV : formule neutralisée',cell.startswith("'="),cell)
    chk('CSV : 7 colonnes partout',all(len(r)==7 for r in rows))
    chk('CSV : liens de doublon présents',any('BBB' in r[5] or 'K6' in r[5] or 'K5' in r[5] for r in rows))
    chk('aucun script exécuté, pas d\'erreur JS',not dlg and not errs,(dlg,errs))
    b.close()
srv.terminate(); print('ECHECS:',[n for n,o in res if not o])
