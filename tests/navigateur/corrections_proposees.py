from commun import *
import subprocess,time,json,urllib.request
from playwright.sync_api import sync_playwright
P=8861
S=[subprocess.Popen(['python3','-m','http.server',str(P),'--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL),subprocess.Popen(['node',ICI+'/serveurs/corrections.js'])]; time.sleep(1.5)
U='http://localhost:8862'; J=lambda p,d=None:json.loads(urllib.request.urlopen(urllib.request.Request(U+p,data=d)).read())
crs=[]
axe=AXE; res=[]
def chk(n,c,i=''): res.append(bool(c)); print('OK  ' if c else 'FAIL',n,'' if c else i)
WID="window.netlifyIdentity=(function(){const h={},u={email:'a@b.fr',jwt:async()=>'t'};return{on(e,f){h[e]=f},init(){h.init&&h.init(u)},open(){},close(){},logout(){h.logout&&h.logout()},currentUser(){return u}}})();"
try:
  with sync_playwright() as p:
    b=p.chromium.launch()
    def page(w=1280,tout=True):
        pg=b.new_page(viewport={'width':w,'height':900}); pg.errs=[]; pg.on('pageerror',lambda e:pg.errs.append(str(e))); pg.on('dialog',lambda d:d.accept())
        def route(r):
            if r.request.url.endswith('/chercheurs.js'): return r.fulfill(content_type='application/javascript',body="const CHERCHEURS=[{nom:'Anita Montclar',variantes:[],actif:true},{nom:'Jasmine Yucca',variantes:[],actif:true}];")
            x=r.request.url
            if 'identity.netlify.com' in x: return r.fulfill(content_type='application/javascript',body=WID)
            if 'api.crossref.org' in x:
                from urllib.parse import urlparse,parse_qs
                q=parse_qs(urlparse(x).query); crs.append(q); its=J('/items')['items']; norm=lambda t:t.lower()
                mk=lambda i,doi:{'DOI':doi,'type':'journal-article','title':[i['title']],'issued':{'date-parts':[[int((i['date'] or '2025')[:4])]]},'container-title':[i['publicationTitle']],'volume':'12','issue':'3','page':'45-67','author':[{'given':(c.get('firstName') or 'A'),'family':(c.get('lastName') or c.get('name','').split(' ')[0])} for c in i['creators']]}
                if 'filter' in q: out=[mk(i,i['doi']) for i in its if i['doi'] and ('doi:'+i['doi'].lower()) in q['filter'][0].split(',')]
                else: out=[mk(i,'10.5555/'+i['key'].lower()) for i in its if i['itemType']=='journalArticle' and q['query.bibliographic'][0].startswith(i['title'][:60]) and i['key'][-1] in '0123']
                return r.fulfill(json={'message':{'items':out}},headers={'access-control-allow-origin':'*'})
            if not x.startswith('http://localhost:%d'%P): return r.abort()
            if 'admin-items' in x: return r.fulfill(json=J('/items'))
            if 'revues-mirabel' in x: return r.fulfill(content_type='application/json',body=urllib.request.urlopen(x.replace(':%d/.netlify/functions/revues-mirabel'%P,':8852/')).read().decode())
            if 'admin-corrections' in x and '.html' not in x:
                q=urllib.request.Request(U+'/c',data=r.request.post_data.encode() if r.request.method=='POST' else None)
                try: o=urllib.request.urlopen(q); return r.fulfill(status=200,content_type='application/json',body=o.read().decode())
                except urllib.error.HTTPError as e: return r.fulfill(status=e.code,content_type='application/json',body=e.read().decode())
            r.continue_()
        pg.route('**/*',route); pg.goto('http://localhost:%d/admin-corrections.html'%P); pg.wait_for_timeout(2500)
        if tout: pg.select_option('#fPer',''); pg.wait_for_timeout(100)
        return pg
    def ax(pg): pg.add_script_tag(content=axe); return pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+" "+v.nodes[0].target))')
    pg=page(tout=False); y=pg.evaluate("PROPS.map(p=>Periode.isArchive(ITEMS.find(i=>i.key===p.key)))"); chk('ouverture sur « Évaluation » : aucune archive, compléments d’un CV signalés',pg.input_value('#fPer')=='eval' and len(y)>0 and not any(y) and 'Dans les archives, 2 notice(s)' in pg.inner_text('#info'),pg.inner_text('#info'))
    pg.select_option('#fPer','arch'); pg.wait_for_timeout(100); y=pg.evaluate("PROPS.map(p=>Periode.isArchive(ITEMS.find(i=>i.key===p.key)))"); chk('archives seules',len(y)>0 and all(y)); pg.close()
    pg=page(); n0=pg.locator('#rows tr').count(); print('   ',pg.inner_text('#info'))
    chk('propositions',n0>40); chk('rien coché',pg.locator('#rows input:checked').count()==0 and pg.locator('#apply').is_disabled()); chk('rien écrit',J('/state')['posts']==0)
    chk('pas de XSS',pg.evaluate('window.XSS')is None and '<img src=x' in pg.inner_text('#rows')); chk('traductions marquées','Traduction probable' in pg.inner_text('#rows'))
    v=ax(pg); chk('axe',v==[],v); pg.screenshot(path=OUT+'corr1280.png')
    pg.click('#all'); k=pg.evaluate("new Set([...document.querySelectorAll('#rows input:checked')].map(i=>i.dataset.id.split('|')[0])).size"); chk('20 notices au plus',k==20,k)
    chk('traductions non cochées d’office',pg.evaluate("[...document.querySelectorAll('#rows tr')].filter(t=>t.textContent.includes('Traduction probable')&&t.querySelector('input').checked).length")==0)
    pg.click('#none'); pg.locator('#rows tr:not(:has(.warn)) input').nth(0).check(); pg.locator('#rows tr:not(:has(.warn)) input').nth(2).check()
    chk('bouton','(2)' in pg.inner_text('#apply')); pg.click('#apply'); chk('confirmation, focus',pg.locator('#confirm').is_visible() and pg.evaluate('document.activeElement.id')=='confirm'); print('   ',pg.inner_text('#confirmText')); chk('toujours rien écrit',J('/state')['posts']==0)
    v=ax(pg); chk('axe confirmation',v==[],v); pg.click('#cancel'); chk('annuler',not pg.locator('#confirm').is_visible() and J('/state')['posts']==0)
    before={x['key']:(x.get('ISSN',''),x['language']) for x in J('/state')['z']}
    pg.click('#apply'); pg.click('#go'); pg.wait_for_timeout(800); st=J('/state'); after={x['key']:(x.get('ISSN',''),x['language']) for x in st['z']}; ch=[k for k in after if after[k]!=before[k]]
    chk('un envoi, 1 ou 2 notices',st['posts']==1 and 1<=len(ch)<=2,(st['posts'],ch)); chk('jamais de valeur remplacée',all(a==c or a=='' for k in ch for a,c in zip(before[k],after[k])))
    chk('compte rendu, focus','modifiée(s)' in pg.inner_text('#report') and pg.evaluate('document.activeElement.id')=='report'); chk('lignes retirées',pg.locator('#rows tr').count()==n0-2); v=ax(pg); chk('axe rapport',v==[],v); pg.screenshot(path=OUT+'corr_rep.png',full_page=False)
    pg.locator('[data-undo]').first.click(); pg.wait_for_timeout(800); now={x['key']:(x.get('ISSN',''),x['language']) for x in J('/state')['z']}; chk('annulation : état initial',now==before); chk('marqué annulé','Annulé' in pg.inner_text('#hist'))
    chk('JS',pg.errs==[],pg.errs)
    # --- prénoms
    pg=page(); 
    pg.select_option('#fField','firstNames'); t=pg.inner_text('#rows'); chk('prénoms','Anita Montclar, Jasmine Yucca' in t and 'A. Montclar, J. Yucca' in t,t)
    pg.click('#all'); chk('prénoms non cochés d’office',pg.locator('#rows input:checked').count()==0)
    pg.select_option('#fField',''); print('   ',pg.inner_text('#crInfo'))
    # --- Crossref
    pg.evaluate("(()=>{const o=CorrectionsCore.crossref;CorrectionsCore.crossref=(i,s)=>o(i,s,{gap:0})})()")
    n1=pg.locator('#rows tr').count(); pg.click('#cr'); pg.wait_for_function("document.getElementById('crInfo').textContent.includes('terminée')",timeout=60000); print('   ',pg.inner_text('#crInfo'),len(crs),'requêtes')
    n2=pg.locator('#rows tr').count(); chk('Crossref ajoute',n2>n1); 
    pg.select_option('#fField','DOI'); chk('DOI liés',pg.locator('#rows .after a[href^="https://doi.org/10.5555/"]').count()>0); v=ax(pg); chk('axe DOI',v==[],v); pg.screenshot(path=OUT+'corr_doi.png',full_page=False)
    k0=J('/state')['posts']; pg.locator('#rows tr:not(:has(.warn)) input').first.check(); kid=pg.locator('#rows input:checked').get_attribute('data-id').split('|')[0]; pg.click('#apply'); pg.click('#go'); pg.wait_for_timeout(700)
    z={x['key']:x for x in J('/state')['z']}; chk('DOI écrit',z[kid]['DOI'].startswith('10.5555/') and J('/state')['posts']==k0+1); chk('DOI retiré de la liste',kid not in pg.inner_html('#rows'))
    pg.select_option('#fField','biblio'); chk('volume, pages encore proposés',kid in pg.inner_html('#rows') and 'volume 12' in pg.inner_text('#rows'))
    pg.select_option('#fField',''); 
    # --- communications
    chk('2 communications',pg.locator('#man .card').count()==2 and pg.evaluate('window.XSS')is None); c1=pg.locator('#man .card',has_text='gamification'); c2=pg.locator('#man .card',has_text='Lyon')
    chk('rien de choisi : bouton inactif',c1.locator('button').is_disabled()); chk('2e : ville affichée, public déjà là',c2.locator('input').count()==0 and c2.locator('select').count()==4)
    c1.locator('input').fill('Aix-en-Provence'); chk('actif',c1.locator('button').is_enabled()); c1.locator('button').click(); chk('pays demandé','pays' in c1.locator('.err').inner_text() and not pg.locator('#confirm').is_visible()); v=ax(pg); chk('axe erreur',v==[],v)
    c1.locator('select').nth(0).select_option('FR'); c1.locator('select').nth(1).select_option('National'); c1.locator('select').nth(4).select_option('No'); c2.locator('select').nth(1).select_option('Yes')
    k0=J('/state')['posts']; c1.locator('button').click(); print('   ',pg.inner_text('#confirmText')); chk('pas encore écrit',J('/state')['posts']==k0); pg.screenshot(path=OUT+'corr_conf.png'); pg.click('#cancel'); chk('retour au bouton',pg.evaluate("document.activeElement.dataset.save")=='CONF0001')
    c1.locator('button').click(); pg.click('#go'); pg.wait_for_timeout(700); z={x['key']:x for x in J('/state')['z']}['CONF0001']; chk('écrit',z['place']=='Aix-en-Provence, France' and z['extra'].endswith('tex.x-country: FR\ntex.x-audience: National\ntex.x-proceedings: No') or z['extra'],z); print('   ',repr(z['extra']))
    chk('DLAB intact','[DLAB]\nhal_create: yes\n[/DLAB]' in z['extra']); chk('reste 2 questions',c1.locator('select').count()==2 and c1.locator('input').count()==0); chk('autre saisie gardée',c2.locator('select').nth(1).input_value()=='Yes')
    print('   ',pg.locator('#hist tr').first.inner_text().replace('\n',' ')[:200]); pg.locator('[data-undo]').first.click(); pg.wait_for_timeout(700); z={x['key']:x for x in J('/state')['z']}['CONF0001']; chk('annulé',z['place']=='' and z['extra']=='Declarant: X\n\n[DLAB]\nhal_create: yes\n[/DLAB]',z)
    v=ax(pg); chk('axe final',v==[],v); chk('JS 2',pg.errs==[],pg.errs); pg.locator('#man').scroll_into_view_if_needed(); pg.screenshot(path=OUT+'corr_man.png')
    for w in (375,320):
        pg=page(w); chk(f'{w} déborde pas',pg.evaluate('document.documentElement.scrollWidth<=innerWidth'),pg.evaluate('document.documentElement.scrollWidth')); v=ax(pg); chk(f'{w} axe',v==[],v); pg.locator('#rows').scroll_into_view_if_needed(); pg.screenshot(path=OUT+f'corr{w}.png'); pg.locator('#man').scroll_into_view_if_needed(); pg.evaluate('document.getElementById("man").scrollIntoView()'); pg.screenshot(path=OUT+f'man{w}.png')
    # --- compléments venus d'un CV
    pg=page(); R=pg.locator('#rows tr'); r=R.filter(has_text='CV importé le 27/12/2026'); t=' '.join(r.all_inner_texts()); chk('compléments du CV',r.count()==4 and '10.1000/cv.1' in t and 'Éditions Exemple' in t and '9782070363735' in t and '11-19 <b>' in t and '1111-1111' not in t,(r.count(),t)); v=ax(pg); chk('axe CV',v==[],v)
    pg.click('#all'); chk('« Tout cocher » les laisse',r.locator('input:checked').count()==0); pg.click('#none'); r.first.scroll_into_view_if_needed(); pg.screenshot(path=OUT+'corr_cv.png')
    pg.select_option('#fField','biblio'); pg.locator('#rows [data-no]').click(); pg.wait_for_timeout(400); chk('écarté','11-19' not in pg.inner_text('#rows') and 'pages' not in J('/sug')['ARTJ0009'] and 'écartée' in pg.inner_text('#msg'),J('/sug'))
    pg.select_option('#fField',''); k0=J('/state')['posts']; b2=R.filter(has_text='Un livre à compléter'); b2.nth(0).locator('input').check(); b2.nth(1).locator('input').check(); pg.click('#apply'); print('   ',pg.inner_text('#confirmText')); pg.click('#go'); pg.wait_for_timeout(700); z={x['key']:x for x in J('/state')['z']}['BOOKCV01']; chk('livre complété',z['publisher']=='Éditions Exemple' and z['ISBN']=='9782070363735' and 'BOOKCV01' not in J('/sug') and b2.count()==0,z)
    pg.locator('[data-undo]').first.click(); pg.wait_for_timeout(700); z={x['key']:x for x in J('/state')['z']}['BOOKCV01']; chk('livre : annulé',z['publisher']=='' and z['ISBN']==''); chk('JS CV',pg.errs==[],pg.errs)
    urllib.request.urlopen(U+'/nobackup').read(); pg=page(); chk('sans sauvegarde : bloqué',pg.locator('#backupStop').is_visible() and pg.locator('#rows input:not([disabled])').count()==0); pg.click('#all'); chk('sans sauvegarde : bouton inactif',pg.locator('#apply').is_disabled())
    b.close()
finally:
  for s in S: s.terminate()
print('TOTAL',sum(res),'/',len(res))
