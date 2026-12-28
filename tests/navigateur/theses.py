from commun import *
import subprocess,time,urllib.request
from playwright.sync_api import sync_playwright
P=8890; S=[subprocess.Popen(['python3','-m','http.server',str(P),'--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL),subprocess.Popen(['node',ICI+'/serveurs/theses.js'])]; time.sleep(1.5)
axe=AXE; res=[]
def chk(n,c,i=''): res.append(bool(c)); print('OK  ' if c else 'FAIL',n,'' if c else i)
try:
  with sync_playwright() as p:
    b=p.chromium.launch()
    def page(w,ok=True):
        c=b.new_context(viewport={'width':w,'height':900},accept_downloads=True); pg=c.new_page(); pg.errs=[]; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
        def route(r):
            u=r.request.url
            if 'functions/theses' in u: return r.fulfill(content_type='application/json',body=urllib.request.urlopen('http://localhost:8891').read().decode()) if page.ok else r.fulfill(status=502,json={})
            if 'localhost' not in u: print('EXTERNE',u); return r.abort()
            r.continue_()
        page.ok=ok; pg.route('**/*',route); pg.goto(f'http://localhost:{P}/theses.html'); pg.wait_for_timeout(900); return pg
    def ax(pg): pg.add_script_tag(content=axe); return pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+" "+v.nodes[0].target))')
    for w in (1280,1024,375,320):
        pg=page(w); v=ax(pg); chk(f'{w} axe',v==[],v); chk(f'{w} déborde pas',pg.evaluate('document.documentElement.scrollWidth<=innerWidth')); chk(f'{w} JS',pg.errs==[],pg.errs); pg.screenshot(path=OUT+f'th{w}.png',full_page=(w==1280))
        if w==375: pg.evaluate("document.getElementById('h-l').scrollIntoView()"); pg.screenshot(path=OUT+'th375b.png')
    pg=page(1280); print('   ',pg.inner_text('#count'),pg.inner_text('#known'),pg.inner_text('.figs').replace('\n',' '))
    chk('XSS',pg.evaluate('window.XSS')is None); chk('50 lignes',pg.locator('#list tbody tr').count()==50); pg.click('#more'); chk('toutes',pg.locator('#list tbody tr').count()==100)
    pg.select_option('#lab','autre'); chk('autre labo',pg.locator('#list tbody tr').count()==1 and 'Magellan' in pg.inner_text('#list')); chk('balises en texte','<b>ailleurs</b>' in pg.inner_text('#list'))
    with pg.expect_download() as d: pg.click('#csv')
    t=open(d.value.path(),encoding='utf-8-sig',newline='').read(); chk('CSV',"'=Une thèse" in t and 'Bérangère L. Szostak' in t and len(t.strip().split('\r\n'))==2,t)
    pg.click('#reset'); pg.select_option('#from','2025'); pg.select_option('#to','2020'); chk('bornes inversées acceptées',pg.locator('#list tbody tr').count()>0)
    pg.click('#reset'); pg.fill('#q','zzz'); chk('aucun résultat','Aucune' in pg.inner_text('#list') and pg.locator('#csv').is_disabled() and not pg.locator('#chart').is_visible()); v=ax(pg); chk('axe vide',v==[],v)
    pg.fill('#q',''); chk('graphique revenu',pg.locator('#chart').is_visible()); chk('JS',pg.errs==[],pg.errs)
    pg=page(1280,False); chk('panne : réessayer',pg.locator('#retry').is_visible()); page.ok=True; pg.click('#retry'); pg.wait_for_timeout(600); chk('repris',pg.locator('#app').is_visible())
    # --- liste gardée, puis theses.fr par le navigateur
    import json
    D=json.loads(urllib.request.urlopen('http://localhost:8891').read()); RAW=json.load(open(ROOT+'/tests/donnees/theses.json')); c=b.new_context(viewport={'width':375,'height':800}); pg=c.new_page(); st={'k':dict(D),'live':RAW,'q':[]}; pg.errs=[]; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
    def rt(r):
        u=r.request.url
        if 'functions/theses' in u: return r.fulfill(json=st['k']) if st['k'] else r.fulfill(status=502,json={})
        if u.startswith('https://theses.fr/api/'): st['q'].append(r.request.headers); return r.fulfill(json=st['live'],headers={'access-control-allow-origin':'*'}) if st['live'] else r.abort()
        r.continue_() if 'localhost' in u else r.abort()
    pg.route('**/*',rt); U=f'http://localhost:{P}/theses.html'; go=lambda **k:(st.update(q=[],**k),pg.goto(U),pg.wait_for_timeout(800))
    go(); chk('liste récente : theses.fr non interrogé',st['q']==[] and 'Liste du' in pg.inner_text('#asof') and pg.is_hidden('#warn'))
    go(k={'theses':None}); chk('sans liste : lue par le navigateur',len(st['q'])==2 and pg.is_visible('#app') and "l’instant" in pg.inner_text('#asof') and pg.is_hidden('#warn'),pg.inner_text('#status')); chk('requête simple',all('x-' not in ' '.join(h) for h in st['q'])); chk('chiffres','27' in pg.inner_text('#known'),pg.inner_text('#known'))
    go(k=None); chk('serveur en panne : idem',pg.is_visible('#app'))
    go(k=dict(D,stale=True,at='2026-12-24T23:30:00.000Z')); chk('liste ancienne : remplacée',"l’instant" in pg.inner_text('#asof') and pg.is_hidden('#warn'))
    go(live=None); chk('theses.fr muet : liste ancienne datée','voici la liste du 25/12/2026' in pg.inner_text('#warn') and pg.is_visible('#app'),pg.inner_text('#warn')); v=ax(pg); chk('axe liste ancienne',v==[],v); chk('déborde pas',pg.evaluate('document.documentElement.scrollWidth<=innerWidth'))
    go(k=None); chk('tout en panne : bouton',pg.is_visible('#retry')); st['live']=RAW; pg.click('#retry'); pg.wait_for_timeout(700); chk('bouton : repris',pg.is_visible('#app')); chk('JS liste',pg.errs==[],pg.errs)
    b.close()
finally:
  for s in S: s.terminate()
print('TOTAL',sum(res),'/',len(res))
