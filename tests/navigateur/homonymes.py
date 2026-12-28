from commun import *
import subprocess,time,json
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['python3','-m','http.server','8809','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
def it(k,t,fn,ln): return {'key':k,'title':t,'itemType':'journalArticle','date':'2024','year':'2024','creators':[{'creatorType':'author','firstName':fn,'lastName':ln}],'flags':{}}
items=[it('A1','Titre Karim','Karim','Said'),it('A2','Titre Khalil','Khalil','Ait Said'),it('A3','Titre ambigu','K.','Said')]
def ok(c,m): print('OK  ' if c else 'FAIL',m)
with sync_playwright() as p:
    b=p.chromium.launch()
    for nom,exp in (('Karim Saïd',['Titre Karim']),('Khalil Ait Said',['Titre Khalil'])):
        pg=b.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.route('**/*',lambda r: r.abort() if not r.request.url.startswith('http://localhost') else r.fulfill(json={'items':items,'docs':[],'matches':{}}) if '/.netlify/' in r.request.url else r.continue_())
        pg.goto('http://localhost:8809/chercheur.html?nom='+nom); pg.wait_for_timeout(1200)
        txt=pg.inner_text('#pubs')
        ok(all(t in txt for t in exp) and 'Titre ambigu' not in txt and sum(t in txt for t in ('Titre Karim','Titre Khalil'))==1,f'chercheur {nom}: {exp}, erreurs {errs}')
        pg.close()
    pg=b.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.route('**/*',lambda r: r.abort() if not r.request.url.startswith('http://localhost') else r.fulfill(json={'items':items}) if '/.netlify/' in r.request.url else r.continue_())
    pg.goto('http://localhost:8809/cv.html'); pg.wait_for_timeout(800)
    pg.select_option('#who','Karim Saïd'); pg.wait_for_timeout(900)
    body=pg.inner_text('body'); ok('Titre Karim' in body and 'Titre Khalil' not in body and 'Titre ambigu' not in body,f'cv Karim, erreurs {errs}')
    b.close()
srv.terminate()
