from commun import *
import subprocess,time,random,json
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['python3','-m','http.server','8817','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
axe=AXE
A=lambda f,l:{'creatorType':'author','firstName':f,'lastName':l}
items=[]
random.seed(5)
for i in range(60):
    t=['journalArticle','conferencePaper','bookSection','book'][i%4]
    cr=[A('Hervé','Chomienne'),A('Ext','Erne%d'%(i%5))] if i%3==0 else [A('Zoé','Zzz%02d'%(59-i)),A('Ext','Erne')]
    items.append({'key':'K%03d'%i,'itemType':t,'title':('Étude %02d'%i) if i%2 else ('Analyse %02d'%i),'date':'%d-01-01'%(2026-i//10),'creators':cr,'doi':'10.1234/abc%d'%i if i==0 else ('javascript:alert(1)' if i==1 else ''),'publicationTitle':'Revue','flags':{'hal_create':'yes'}})
res=[]
def chk(n,c,i=''): res.append(bool(c)); print(('OK  ' if c else 'FAIL'),n,(i if not c else ''))
with sync_playwright() as p:
    b=p.chromium.launch()
    def page(w):
        pg=b.new_page(viewport={'width':w,'height':900}); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        def route(r):
            u=r.request.url
            if u.startswith('http://localhost:8817'):
                if 'public-suivi' in u: return r.fulfill(json={'items':items})
                if 'hal-check' in u: return r.fulfill(json={'matches':{},'docs':[]})
                return r.continue_()
            r.abort()
        pg.route('**/*',route); pg.goto('http://localhost:8817/suivi.html'); pg.wait_for_timeout(1800); return pg,errs
    pg,errs=page(1280)
    first=lambda: pg.inner_text('#rows tr:first-child td.title')
    chk('tri par défaut : année décroissante', pg.inner_text('#rows tr:first-child td:first-child').strip()=='2026')
    pg.click('button[data-sort=title]'); pg.wait_for_timeout(200)
    chk('tri titre A→Z', first().startswith('Analyse 00'), first()[:30]); chk('aria-sort titre ascending', pg.get_attribute('th[data-sortcol=title]','aria-sort')=='ascending'); chk('année repasse à none', pg.get_attribute('th[data-sortcol=year]','aria-sort')=='none')
    pg.click('button[data-sort=title]'); pg.wait_for_timeout(200); chk('tri titre Z→A', first().startswith('Étude 59'), first()[:30]); chk('aria-sort descending', pg.get_attribute('th[data-sortcol=title]','aria-sort')=='descending')
    pg.click('button[data-sort=year]'); pg.wait_for_timeout(200); y=pg.inner_text('#rows tr:first-child td:first-child').strip(); chk('année : 1er clic = récentes d’abord', y=='2026', y)
    pg.click('button[data-sort=year]'); pg.wait_for_timeout(200); y=pg.inner_text('#rows tr:first-child td:first-child').strip(); chk('année : 2e clic = anciennes d’abord', y=='2021', y)
    pg.click('button[data-sort=authors]'); pg.wait_for_timeout(200); a=pg.inner_text('#rows tr:first-child td.auth'); chk('tri auteurs', a.startswith('Chomienne') , a[:30])
    pg.click('button[data-sort=rank]'); pg.wait_for_timeout(200); chk('tri rang sans erreur', pg.get_attribute('th[data-sortcol=rank]','aria-sort')=='ascending')
    pg.click('button[data-sort=year]'); pg.click('button[data-sort=year]'); pg.wait_for_timeout(200)
    chk('retour page 1 après tri', pg.inner_text('#pageInfo').startswith('1–'), pg.inner_text('#pageInfo'))
    # liens auteurs
    pg.fill('#q','Analyse 00'); pg.wait_for_timeout(300)
    lk=pg.locator('#rows a.lab-author'); chk('auteur du labo = lien fiche', lk.count()==1 and 'chercheur.html?nom=Herv%C3%A9%20Chomienne' in lk.first.get_attribute('href'), lk.count())
    chk('auteur externe non lié', 'Erne0 Ext' in pg.inner_text('#rows tr:first-child td.auth') and pg.locator('#rows tr:first-child td.auth a').count()==1)
    chk('DOI valide = lien https (titre et ligne DOI)', pg.locator('#rows a[href="https://doi.org/10.1234/abc0"]').count()==2)
    pg.fill('#q','Étude 01'); pg.wait_for_timeout(300)
    chk('DOI dangereux non lié', pg.locator('#rows a[href^="javascript"]').count()==0 and 'javascript:alert(1)' in pg.inner_text('#rows'))
    pg.fill('#q','')
    # liens de saut
    pg.click('.jumps a[data-open=foldCharts]'); pg.wait_for_timeout(500); chk('lien graphiques ouvre le bloc', pg.evaluate("document.getElementById('foldCharts').open"))
    pg.add_script_tag(content=axe); v=pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+":"+v.nodes.length))'); chk('axe bureau '+str(v), v==[]); chk('pas d’erreur JS', errs==[], errs)
    # mobile
    pm,e2=page(375)
    chk('mobile : 20 lignes par défaut', pm.locator('#rows tr').count()==20, pm.locator('#rows tr').count()); chk('mobile : select = 20', pm.input_value('#pageSize')=='20')
    chk('mobile : filtres repliés', not pm.locator('#filterType').is_visible()); chk('mobile : recherche visible', pm.locator('#q').is_visible()); chk('mobile : bouton filtres visible', pm.locator('#filtersToggle').is_visible())
    pm.click('#filtersToggle'); chk('mobile : déplie', pm.locator('#filterType').is_visible() and pm.get_attribute('#filtersToggle','aria-expanded')=='true')
    pm.select_option('#filterType','book'); pm.select_option('#filterNeeds','needsAction'); 
    chk('mobile : libellé 2 actifs', '2 actifs' in pm.inner_text('#filtersToggle'), pm.inner_text('#filtersToggle'))
    pm.click('#filtersToggle'); chk('mobile : replie, compteur gardé', not pm.locator('#filterType').is_visible() and '2 actifs' in pm.inner_text('#filtersToggle'))
    pm.click('#reset') if pm.locator('#reset').is_visible() else None
    pm.evaluate("document.getElementById('reset').click()"); pm.wait_for_timeout(200); chk('reset : libellé simple', pm.inner_text('#filtersToggle')=='Filtres', pm.inner_text('#filtersToggle'))
    chk('mobile : sélecteur de tri visible', pm.locator('#sortSel').is_visible()); pm.select_option('#sortSel','title:asc'); pm.wait_for_timeout(200)
    chk('mobile : tri titre', pm.inner_text('#rows tr:first-child td.title').startswith('Analyse 00'), pm.inner_text('#rows tr:first-child td.title')[:30])
    chk('mobile : pas de débordement', pm.evaluate('document.documentElement.scrollWidth<=window.innerWidth'))
    pm.add_script_tag(content=axe); v=pm.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+":"+v.nodes.length))'); chk('axe mobile '+str(v), v==[]); chk('mobile : pas d’erreur JS', e2==[], e2)
    print('hauteur mobile',pm.evaluate('document.documentElement.scrollHeight'))
    b.close()
srv.terminate()
print('TOTAL',sum(res),'/',len(res))
