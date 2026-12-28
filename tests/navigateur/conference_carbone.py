from commun import *
import subprocess,time,json
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['python3','-m','http.server','8813','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
axe=AXE
def ok(c,m): print('OK  ' if c else 'FAIL',m)
sent=[]; ext=set()
with sync_playwright() as p:
    b=p.chromium.launch()
    for w in (1280,375):
        ctx=b.new_context(viewport={'width':w,'height':900}); pg=ctx.new_page(); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e)))
        def route(r):
            u=r.request.url
            if not u.startswith('http://localhost:8813'): ext.add(u[:60]); return r.abort()
            if 'zotero-create-item' in u: sent.append(json.loads(r.request.post_data)); return r.fulfill(json={'ok':True,'key':'K1','url':'https://www.zotero.org/x'})
            if '/.netlify/functions/' in u: return r.fulfill(json={'items':[],'matches':[],'found':False,'via':'none','results':[]})
            return r.continue_()
        pg.route('**/*',route); pg.goto('http://localhost:8813/conference.html'); pg.wait_for_timeout(700)
        out=lambda: pg.inner_text('#carbon-out')
        ok('Renseignez' in out(), f'{w} message initial')
        pg.fill('[name=city]','Lyon'); pg.select_option('[name=country]','FR'); pg.wait_for_timeout(900)
        t=out(); ok('Guyancourt → Lyon' in t and 'entre' in t and 'train' in t, f'{w} fourchette Lyon: {t}')
        pg.select_option('#travelMode','train'); pg.wait_for_timeout(500); t=out(); ok('(train)' in t and 'entre' not in t, f'{w} train: {t}')
        pg.fill('#travelPersons','2'); pg.wait_for_timeout(500); ok('2 personnes' in out(), f'{w} 2 personnes')
        pg.select_option('#travelMode','aucun'); pg.wait_for_timeout(400); ok('aucune émission' in out(), f'{w} à distance')
        pg.select_option('#travelMode','avion'); pg.fill('[name=city]','Venise'); pg.select_option('[name=country]','IT'); pg.wait_for_timeout(600); t=out(); ok('Venise' in t and 'avion' in t, f'{w} Venise: {t}')
        pg.fill('[name=city]','Zzzville'); pg.wait_for_timeout(600); ok('position approchée' in out(), f'{w} ville inconnue')
        pg.evaluate(axe); v=pg.evaluate("axe.run().then(r=>r.violations.map(v=>v.id+':'+v.nodes.length))")
        ok(v==[], f'{w} axe {v}'); ok(pg.evaluate('document.documentElement.scrollWidth')-w<=0, f'{w} pas de débordement'); ok(not errs, f'{w} erreurs JS {errs}')
        if w==1280:
            pg.fill('[name=city]','Lyon'); pg.select_option('[name=country]','FR'); pg.select_option('#travelMode','train'); pg.wait_for_timeout(500)
            pg.fill('[name=title]','Titre de test'); 
            pg.fill('#authors-list input[placeholder="Nom *"]','Dupont'); pg.fill('#authors-list input[placeholder="Prénom"]','Jean')
            pg.fill('[name=conferenceName]','Colloque test'); pg.fill('[name=startDate]','2026-05-04')
            pg.select_option('[name=language]','fr')
            for n in ('audience','peer','invited','proceedings'):
                opts=pg.eval_on_selector(f'[name={n}]','s=>[...s.options].map(o=>o.value).filter(Boolean)'); pg.select_option(f'[name={n}]',opts[0])
            for n in ('declarant',):
                opts=pg.eval_on_selector(f'[name={n}]','s=>[...s.options].map(o=>o.value).filter(Boolean)'); pg.select_option(f'[name={n}]',opts[0])
            pg.select_option('[name=optHal]','no'); pg.select_option('[name=optComms]','no')
            pg.click('button[type=submit]'); pg.wait_for_timeout(2500)
            ok(len(sent)==1, f'envoi: {len(sent)} ; status {pg.inner_text("#pub-status")[:80]}')
            if sent:
                ex=sent[0]['extra']; print(ex)
                ok('carbon_mode: train' in ex and 'carbon_persons: 2' in ex and 'carbon_km: 39' in ex, 'lignes carbone dans Extra')
                ok('Guyancourt' not in ex, 'le départ n’est pas stocké')
        ctx.close()
    print('EXTERNES',ext)
    b.close()
srv.terminate()
