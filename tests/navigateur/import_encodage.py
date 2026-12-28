from commun import *
import subprocess,time
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['python3','-m','http.server','8808','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
csv="Type;Titre;Auteurs;Année;Revue\nArticle;Étude des pratiques managériales;Dupont, Éloïse;2024;Revue française de gestion\n"
with sync_playwright() as p:
    b=p.chromium.launch()
    for name,data in (('utf8',csv.encode('utf-8')),('cp1252',csv.encode('cp1252'))):
        pg=b.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.route('**/*',lambda r: r.abort() if not r.request.url.startswith('http://localhost') else r.fulfill(json={'items':[],'matches':{}}) if '/.netlify/' in r.request.url else r.continue_())
        pg.goto('http://localhost:8808/import.html'); pg.set_input_files('#file',{'name':'t.csv','mimeType':'text/csv','buffer':data}); pg.wait_for_timeout(900)
        st=pg.inner_text('#load-status'); ok='Étude des pratiques managériales' in pg.inner_text('body') and not errs and ('Windows-1252' in st)==(name=='cp1252'); print('OK  ' if ok else 'FAIL',name,st[:120].replace('\n',' '),errs)
        pg.close()
    b.close()
srv.terminate()
