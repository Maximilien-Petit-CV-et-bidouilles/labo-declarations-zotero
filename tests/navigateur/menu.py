from commun import *
import subprocess,time
from playwright.sync_api import sync_playwright
# Le menu : trois familles, page courante, repli sur téléphone, icônes, sur toutes les pages.
P=8896; srv=subprocess.Popen(['python3','-m','http.server',str(P),'--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1); res=[]
def chk(n,c,i=''): res.append(bool(c)); print('OK  ' if c else 'FAIL',n,'' if c else i)
pages=sorted(f for f in os.listdir(ROOT) if f.endswith('.html'))
symboles=set(re.findall(r'<symbol id="([^"]+)"',open(os.path.join(ROOT,'assets','menu-icons.svg'),encoding='utf-8').read()))
attendu=None
for f in pages:
    s=open(os.path.join(ROOT,f),encoding='utf-8').read()
    nav=re.search(r'<nav class="topnav".*?</nav>',s,re.S).group(0)
    nu=nav.replace(' active','').replace(' class="active"','').replace(' aria-current="page"','')
    attendu=attendu or nu
    chk(f'{f} : même menu que les autres, icônes connues, bouton',nu==attendu and set(re.findall(r'menu-icons\.svg#([\w-]+)',s))<=symboles and s.count('class="menu-btn"')==1)
try:
  with sync_playwright() as p:
    b=p.chromium.launch()
    for w in (1280,768,375,320):
        ctx=b.new_context(viewport={'width':w,'height':800}); pg=ctx.new_page(); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e)))
        ctx.route('**/*',lambda r:r.fulfill(json={'items':[],'count':0,'results':[]}) if '/.netlify/' in r.request.url else r.continue_() if 'localhost' in r.request.url else r.abort())
        for n in ('index','suivi','collaborations','admin-hal'):
            pg.goto(f'http://localhost:{P}/{n}.html'); pg.wait_for_timeout(500)
            lien=pg.locator('.topnav a').nth(1); btn=pg.locator('.menu-btn')
            if w<=740:
                chk(f'{w} {n} : menu replié',not lien.is_visible() and btn.is_visible() and btn.get_attribute('aria-expanded')=='false')
                btn.click(); chk(f'{w} {n} : le bouton déplie',lien.is_visible() and btn.get_attribute('aria-expanded')=='true')
            else: chk(f'{w} {n} : menu visible sans bouton',lien.is_visible() and not btn.is_visible())
            dehors=pg.evaluate("[...document.querySelectorAll('.topnav a')].filter(a=>{const r=a.getBoundingClientRect(),i=a.querySelector('svg').getBoundingClientRect();return r.right>innerWidth+1||a.scrollWidth>a.clientWidth+1||i.width<18||i.width>30}).map(a=>a.textContent)")
            chk(f'{w} {n} : 11 liens entiers',pg.locator('.topnav a').count()==11 and dehors==[] and pg.evaluate('document.documentElement.scrollWidth<=innerWidth'),dehors)
            if w<=740:
                pg.keyboard.press('Escape'); chk(f'{w} {n} : Échap referme',not lien.is_visible() and pg.evaluate("document.activeElement.className")=='menu-btn')
        chk(f'{w} JS',errs==[],errs); ctx.close()
    ctx=b.new_context(viewport={'width':375,'height':800},java_script_enabled=False); pg=ctx.new_page(); pg.goto(f'http://localhost:{P}/index.html')
    chk('sans JavaScript : menu déplié sur téléphone',pg.locator('.topnav a').nth(1).is_visible() and not pg.locator('.menu-btn').is_visible()); ctx.close()
    b.close()
finally: srv.terminate()
print(sum(res),'/',len(res)); raise SystemExit(0 if all(res) else 1)
