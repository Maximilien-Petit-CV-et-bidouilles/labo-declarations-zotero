from commun import *
import subprocess,time
from playwright.sync_api import sync_playwright
P=8894; srv=subprocess.Popen(['python3','-m','http.server',str(P),'--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1); res=[]
def chk(n,c,i=''): res.append(bool(c)); print('OK  ' if c else 'FAIL',n,'' if c else i)
try:
  with sync_playwright() as p:
    b=p.chromium.launch()
    for w in (1280,375,320):
        pg=b.new_page(viewport={'width':w,'height':900}); errs=[]; ext=[]
        pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.route('**/*',lambda r:r.continue_() if 'localhost' in r.request.url else (ext.append(r.request.url),r.abort()))
        ax=lambda: pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+" "+v.nodes[0].target))')
        cards=lambda: pg.locator('#list > li').count()
        pg.goto(f'http://localhost:{P}/presse.html'); pg.wait_for_timeout(400); pg.add_script_tag(content=AXE)
        chk(f'{w} 31 fiches',cards()==31,cards()); v=ax(); chk(f'{w} axe',v==[],v); chk(f'{w} déborde pas',pg.evaluate('document.documentElement.scrollWidth<=innerWidth'))
        pg.screenshot(path=OUT+f'presse{w}.png'); 
        chk(f'{w} sans thème : vide',pg.locator('#list > li',has_text='Thierry Côme').locator('.themes').count()==0)
        for bt in pg.locator('.ideas button').all():
            bt.click(); n=cards(); chk(f'{w} exemple {bt.inner_text()} ({n})',2*(bt.inner_text()!='Intelligence artificielle')<=n<31 and n>0 and bt.get_attribute('aria-pressed')=='true')
        v=ax(); chk(f'{w} axe exemple choisi',v==[],v); pg.screenshot(path=OUT+f'presse{w}b.png'); pg.locator('.ideas button').last.click(); chk(f'{w} second appui : tout',cards()==31)
        chk(f'{w} sans réponse : six formats à confirmer, aucun accord affiché',pg.evaluate("PresseCore.FICHES.every((c,i)=>{const l=document.querySelectorAll('#list > li')[i];return c.medias||(l.querySelectorAll('.attente li').length===6&&!l.querySelector('.oui'))})"))
        pg.evaluate("PresseCore.FICHES[0].nom='Camille Exemple';PresseCore.FICHES[1].nom='Dominique Exemple';PresseCore.FICHES[0].medias={oui:['conference','presse','radio','article'],non:['tv','video']};PresseCore.FICHES[1].medias={oui:[],non:['tv']};show()")
        c=pg.locator('#list > li').first; chk(f'{w} accepte puis refuse',c.locator('.oui li').count()==4 and c.locator('.non li').count()==2 and 'Accepte' in c.inner_text() and 'Refuse' in c.inner_text(),c.inner_text())
        d=pg.locator('#list > li').nth(1); chk(f'{w} refus seul',d.locator('.oui').count()==0 and d.locator('.non li').count()==1 and d.locator('.attente li').count()==5)
        pg.click('[data-f=tv]'); t=pg.inner_text('#list'); chk(f'{w} filtre TV : refus écartés',cards()==29 and 'Exemple' not in t and 'à confirmer' in pg.inner_text('#count'),pg.inner_text('#count'))
        pg.click('[data-f=radio]'); chk(f'{w} filtre radio : accord devant',cards()==31 and 'Camille' in pg.locator('#list > li').first.inner_text() and '1 d’accord, 30 à confirmer' in pg.inner_text('#count') and pg.locator('#formats [aria-pressed=true]').count()==1,pg.inner_text('#count'))
        pg.click('.ideas button >> nth=0'); chk(f'{w} sujet et format',cards()==4); v=ax(); chk(f'{w} axe filtres',v==[],v); pg.screenshot(path=OUT+f'presse{w}f.png'); pg.click('.ideas button >> nth=0'); pg.click('[data-f=radio]'); chk(f'{w} filtre retiré',cards()==31)
        c=pg.locator('#list > li').first
        v=ax(); chk(f'{w} axe pastilles',v==[],v); chk(f'{w} pastilles ne débordent pas',pg.evaluate('document.documentElement.scrollWidth<=innerWidth')); c.scroll_into_view_if_needed(); pg.screenshot(path=OUT+f'presse{w}m.png'); c.screenshot(path=OUT+f'presse{w}c.png')
        pg.fill('#q','<img src=x onerror=1>zzz'); chk(f'{w} aucun','Aucun chercheur' in pg.inner_text('#count') and cards()==0)
        pg.fill('#q','handicap'); pg.keyboard.press('Enter'); chk(f'{w} handicap',cards()==1 and 'Zirari' in pg.inner_text('#list') and pg.url.endswith('/presse.html'))
        chk(f'{w} contact',pg.locator('a[href="tel:+33139255052"]').count()==1 and pg.locator('.contact a[href^="mailto:maximilien.petit@uvsq.fr"]').count()==1)
        chk(f'{w} JS et réseau',errs==[] and ext==[],(errs,ext)); pg.close()
    b.close()
finally: srv.terminate()
print('TOTAL',sum(res),'/',len(res))
