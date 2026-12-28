from commun import *
import subprocess,time
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['python3','-m','http.server','8824','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
A=lambda f,l,t='author':{'creatorType':t,'firstName':f,'lastName':l}
items=[
 {'key':'K1','itemType':'journalArticle','title':'Étude A','date':'2024-01-01','creators':[{'creatorType':'author','name':'Médecins Sans Frontières'},A('Hervé','Chomienne')],'doi':'DOI: 10.1234/a#b.','flags':{}},
 {'key':'K2','itemType':'book','title':'Livre édité','date':'2023-01-01','creators':[A('Hervé','Chomienne','editor')],'flags':{}},
 {'key':'K3','itemType':'bookSection','title':'Chapitre','date':'2022-01-01','creators':[A('Ext','Erne'),A('Hervé','Chomienne','editor')],'doi':'https://doi.org/10.1234/c','flags':{}},
 {'key':'K4','itemType':'journalArticle','title':'Sans date','date':'','creators':[A('Hervé','Chomienne')],'flags':{}},
]
res=[]
def chk(n,c,i=''): res.append(bool(c)); print('OK  ' if c else 'FAIL',n,'' if c else i)
with sync_playwright() as p:
    b=p.chromium.launch()
    def page(url,status=200,html=False):
        pg=b.new_page(viewport={'width':1280,'height':900}); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        def route(r):
            u=r.request.url
            if u.startswith('http://localhost:8824'):
                if 'public-suivi' in u:
                    if status!=200: return r.fulfill(status=status,content_type='text/html',body='<html>Bad gateway</html>')
                    return r.fulfill(json={'items':items})
                if 'hal-check' in u: return r.fulfill(json={'matches':{},'docs':[]})
                return r.continue_()
            r.abort()
        pg.route('**/*',route); pg.goto('http://localhost:8824/'+url); pg.wait_for_timeout(1800); return pg,errs
    pg,errs=page('suivi.html')
    t=pg.inner_text('#rows')
    chk('auteur champ unique affiché', 'Médecins Sans Frontières' in t, t[:200])
    pg.fill('#q','Hervé Chomienne'); pg.wait_for_timeout(300); n1=pg.locator('#rows tr').count()
    pg.fill('#q','Chomienne Hervé'); pg.wait_for_timeout(300); n2=pg.locator('#rows tr').count()
    chk('recherche Prénom Nom = Nom Prénom (4 notices, éditeurs affichés inclus)', n1==n2==4, (n1,n2))
    pg.fill('#q','chomienne, hervé'); pg.wait_for_timeout(300); chk('virgule ignorée', pg.locator('#rows tr').count()==4)
    pg.fill('#q','sans frontieres'); pg.wait_for_timeout(300); chk('recherche organisation sans accent', pg.locator('#rows tr').count()==1)
    pg.fill('#q','Chomienne Inconnu'); pg.wait_for_timeout(300); chk('tous les mots exigés', pg.locator('#rows tr').count()==0 or 'Aucun' in pg.inner_text('#rows'))
    pg.fill('#q','10.1234/a'); pg.wait_for_timeout(300); chk('recherche par DOI', pg.locator('#rows tr').count()==1)
    chk('DOI nettoyé + encodé (titre et ligne DOI)', pg.locator('#rows a[href="https://doi.org/10.1234/a%23b"]').count()==2, pg.inner_html('#rows')[-400:])
    chk('pas d’erreur JS', errs==[], errs)
    pe,e2=page('suivi.html',status=502)
    chk('502 HTML : message serveur, pas « connexion »', 'serveur a renvoyé une erreur' in pe.inner_text('body'), pe.inner_text('body')[:200])
    pc,e3=page('chercheur.html?nom=Herv%C3%A9%20Chomienne')
    t=pc.inner_text('#pubs'); print(t[:300].replace('\n',' | '))
    chk('fiche : 3 publications (éditeur seul sans auteur compté, éditeur avec auteur non)', 'Publications (3)' in t, t[:120])
    chk('fiche : sans date en dernier', t.rfind('Sans date')>t.rfind('2022'), t)
    chk('fiche : DOI sans double préfixe', pc.locator('#pubs a[href="https://doi.org/10.1234/c"]').count()==0 and pc.locator('#pubs a[href*="doi.org/https"]').count()==0)
    chk('fiche : pas d’erreur JS', e3==[], e3)
    b.close()
srv.terminate(); print('TOTAL',sum(res),'/',len(res))
