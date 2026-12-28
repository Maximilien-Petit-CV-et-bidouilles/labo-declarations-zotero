from commun import *
import subprocess,time
from playwright.sync_api import sync_playwright
P=8897; srv=subprocess.Popen(['python3','-m','http.server',str(P),'--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1); res=[]
def chk(n,c,i=''): res.append(bool(c)); print('OK  ' if c else 'FAIL',n,'' if c else i)
try:
  with sync_playwright() as p:
    b=p.chromium.launch()
    for w in (1280,375,320):
        ctx=b.new_context(viewport={'width':w,'height':900}); pg=ctx.new_page(); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e)))
        ctx.route('**/*',lambda r:r.fulfill(json={'items':[],'count':0,'results':[]}) if '/.netlify/' in r.request.url else r.continue_() if 'localhost' in r.request.url else r.abort())
        wide=lambda: pg.evaluate('document.documentElement.scrollWidth<=innerWidth')
        axe=lambda: pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+" "+v.nodes[0].target))')
        pg.goto(f'http://localhost:{P}/aide.html'); pg.wait_for_timeout(300); pg.add_script_tag(content=AXE)
        chk(f'{w} quatre pas à pas, dix questions repliées',pg.locator('.steps').count()==4 and pg.locator('.faq details').count()==10 and pg.locator('.faq details[open]').count()==0)
        v=axe(); chk(f'{w} axe',v==[],v); chk(f'{w} déborde pas',wide()); pg.screenshot(path=OUT+f'aide{w}.png',full_page=True)
        s=pg.locator('.faq summary').first; s.focus(); pg.keyboard.press('Enter'); chk(f'{w} question ouverte au clavier',pg.is_visible('.faq details:first-child p'))
        pg.evaluate("document.querySelectorAll('.faq details').forEach(d=>d.open=true)"); v=axe(); chk(f'{w} axe, tout ouvert',v==[],v); chk(f'{w} ouvert : déborde pas',wide()); pg.screenshot(path=OUT+f'aide{w}o.png',full_page=True)
        for f,t in (('publication','article'),('conference','communication'),('import','import'),('cv','cv')):
            pg.goto(f'http://localhost:{P}/{f}.html'); pg.wait_for_timeout(300); chk(f'{w} {f} déborde pas',wide()); pg.screenshot(path=OUT+f'aide_{f}{w}.png')
            with ctx.expect_page() as n: pg.click('.help-link a')
            n=n.value; n.wait_for_load_state(); chk(f'{w} {f} : bon pas à pas, formulaire resté ouvert',n.url.endswith('/aide.html#'+t) and n.locator('#'+t).bounding_box()['y']<450 and pg.url.endswith(f'/{f}.html'),n.url); n.close()
        pg.goto(f'http://localhost:{P}/index.html'); chk(f'{w} accueil',pg.locator('.card a[href="/aide.html"]').count()==1 and wide()); pg.screenshot(path=OUT+f'aide_accueil{w}.png',full_page=True)
        chk(f'{w} JS',errs==[],errs); ctx.close()
    b.close()
finally: srv.terminate()
print(sum(res),'/',len(res)); raise SystemExit(0 if all(res) else 1)
