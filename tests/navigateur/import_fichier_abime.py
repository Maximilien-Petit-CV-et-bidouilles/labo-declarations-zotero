# Import : un guillemet (CSV) ou une accolade (BibTeX) qui manque ne doit pas faire disparaître de notices sans le dire (données inventées)
from commun import *
import subprocess,time
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['python3','-m','http.server','8843','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
ok=lambda c,m,i='': print('OK  ' if c else 'FAIL',m,'' if c else i)
l=lambda n,q='',a='Durand, Marie': f'article;{q}Titre inventé {n};{a};2025;Revue inventée'
H='type;titre;auteurs;date;revue_ouvrage_ou_manifestation\n'
bon=H+'\n'.join(l(i) for i in range(1,4)); abime=H+'\n'.join([l(1,a='Dupont Jean, Martin Paul'),l(2,'"'),l(3),l(4)])
e=lambda n,f='}': '@article{cle%d,\n title = {Titre inventé %d},\n author = {Durand, Marie},\n year = {2025},\n journal = {Revue inventée}\n%s\n'%(n,n,f)
with sync_playwright() as p:
    b=p.chromium.launch()
    for w in (1280,375,320):
        pg=b.new_page(viewport={'width':w,'height':900}); errs=[]; pg.on('pageerror',lambda x:errs.append(str(x)))
        pg.route('**/*',lambda r: r.abort() if not r.request.url.startswith('http://localhost') else r.fulfill(json={'items':[],'matches':{}}) if '/.netlify/' in r.request.url else r.continue_())
        def charge(nom,t): pg.set_input_files('#file',{'name':nom,'mimeType':'text/plain','buffer':t.encode()}); pg.wait_for_timeout(900)
        lost=lambda: pg.inner_text('#file-lost').replace('\u00a0',' ') if pg.is_visible('#file-lost') else ''
        pg.goto('http://localhost:8843/import.html'); charge('a.csv',abime); t=lost(); corps=pg.inner_text('#card-preview').replace('\u00a0',' ')
        ok('2 notices du fichier n’ont pas été lues' in t and 'Un guillemet manque' in t,f'{w} CSV : message',t); ok('Guillemet non refermé dans la ligne 3' in corps and 'séparez-les par un point-virgule' in corps,f'{w} CSV : ligne et auteurs signalés',corps[:900])
        ok(pg.evaluate('document.documentElement.scrollWidth')<=w,f'{w} sans débordement'); pg.screenshot(path=OUT+f'csv_{w}.png',full_page=True)
        pg.evaluate(AXE); v=pg.evaluate("axe.run().then(r=>r.violations.map(v=>v.id))"); ok(not v,f'{w} axe',v)
        charge('b.csv',bon); ok(lost()=='',f'{w} fichier correct : le message disparaît',lost())
        charge('c.bib',e(1)+e(2,'')+e(3)); t=lost(); ok('1 notice du fichier n’a pas été lue' in t and 'Une accolade manque' in t,f'{w} BibTeX : message',t); ok(not errs,f'{w} aucune erreur JS',errs); pg.close()
    b.close()
srv.terminate()
