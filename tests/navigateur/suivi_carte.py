# Suivi : carte des communications par pays (ronds, liste des pays, « Depuis 2024 », Europe, filtres)
from commun import *
import subprocess,time
from playwright.sync_api import sync_playwright
P=8857; U='http://localhost:%d'%P
srv=subprocess.Popen(['python3','-m','http.server',str(P),'--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
res=[]
def chk(n,c,i=''): res.append(bool(c)); print('OK  ' if c else 'FAIL',n,'' if c else i)
lieux=['Paris, France']*9+['Sofia, Bulgarie']*5+['Rabat, Maroc']*4+['Bruxelles, Belgique']*2+['Luxembourg, Luxembourg','Chicago, États-Unis','Tsukuba, Japon','','En ligne']
items=[{'key':'K%03d'%i,'itemType':'conferencePaper','title':'Communication inventée %d'%i,'date':'%d-05-01'%(2025 if i%2 else 2021),'place':l,'conferenceName':'Colloque inventé',
  'creators':[{'creatorType':'author','firstName':'A','lastName':'Passant'}],'flags':{}} for i,l in enumerate(lieux)]
items.append({'key':'LIVRE','itemType':'book','title':'Un livre','date':'2025','place':'Rome, Italie','creators':[],'flags':{}})
S={'monde':'ok'}
with sync_playwright() as p:
    b=p.chromium.launch()
    def page(w):
        pg=b.new_context(viewport={'width':w,'height':850}).new_page(); pg.errs=[]; pg.seen=[]; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
        def route(r):
            u=r.request.url
            if not u.startswith(U): return r.abort()
            if 'monde.json' in u:
                pg.seen.append(u)
                if S['monde']!='ok': return r.fulfill(status=500,body='')
            if 'public-suivi' in u: return r.fulfill(json={'items':items})
            if 'hal-check' in u: return r.fulfill(json={'matches':{},'docs':[]})
            if 'functions' in u: return r.fulfill(json={})
            return r.continue_()
        pg.route('**/*',route); pg.goto(U+'/suivi.html'); pg.wait_for_selector('#rows td.title'); pg.wait_for_timeout(700); return pg
    fits=lambda pg: pg.evaluate('document.documentElement.scrollWidth-innerWidth')
    boutons=lambda pg: pg.locator('#cartePays button').all_inner_texts()
    for w in (1280,375,320):
        pg=page(w)
        chk(f'{w} le fond n’est pas chargé tant que le bloc est fermé',pg.seen==[],pg.seen)
        pg.click('#foldCarte > summary'); pg.wait_for_selector('#carteSvg circle')
        intro=pg.inner_text('#carteIntro')
        chk(f'{w} comptes',intro=='23 communications dans 7 pays. 2 sans pays reconnu, absentes de la carte.',intro)
        chk(f'{w} un rond par pays, le livre ignoré',pg.locator('#carteSvg circle').count()==len(boutons(pg)) and boutons(pg)[0]=='France (9)' and not any('Italie' in x for x in boutons(pg)),boutons(pg))
        pg.click('#cartePays button:has-text("Bulgarie")')
        chk(f'{w} liste du pays',pg.locator('#carteListe li').count()==5 and 'Bulgarie' in pg.inner_text('#carteListe h3'))
        chk(f'{w} bouton enfoncé et focus gardé',pg.evaluate("document.activeElement.getAttribute('aria-pressed')")=='true')
        pg.click('[data-periode=eval]')
        chk(f'{w} depuis 2024 : moins de communications',boutons(pg)[0]=='France (4)' and pg.locator('#carteListe li').count()==3,(boutons(pg),pg.locator('#carteListe li').count()))
        pg.click('[data-periode=all]'); monde=pg.get_attribute('#carteSvg','viewBox')
        pg.click('[data-zone=europe]'); chk(f'{w} Europe zoome',pg.get_attribute('#carteSvg','viewBox')!=monde)
        pg.locator('#foldCarte').screenshot(path=OUT+f'carte_europe_{w}.png')
        pg.click('[data-zone=monde]'); pg.locator('#carteSvg circle').first.click(position={'x':3,'y':10},force=True)
        pg.locator('#foldCarte').screenshot(path=OUT+f'carte_monde_{w}.png')
        chk(f'{w} pas de débordement',fits(pg)<=0,fits(pg))
        pg.mouse.move(0,849); pg.wait_for_timeout(400); pg.add_script_tag(content=AXE); v=pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+":"+v.nodes.length+" "+v.nodes[0].target))'); chk(f'{w} axe',v==[],v)
        pg.fill('#q','Communication inventée 1'); pg.wait_for_timeout(600)
        chk(f'{w} suit la recherche',pg.inner_text('#carteIntro').startswith('12 communications dans 5 pays'),pg.inner_text('#carteIntro'))
        chk(f'{w} JS',pg.errs==[],pg.errs)
    S['monde']='ko'; pg=page(375); pg.click('#foldCarte > summary'); pg.wait_for_timeout(600)
    chk('fond indisponible : message',"n’a pas pu être chargée" in pg.inner_text('#carteIntro'))
    S['monde']='ok'; pg.click('#foldCarte > summary'); pg.click('#foldCarte > summary'); pg.wait_for_selector('#carteSvg circle'); chk('rouvrir recharge',True)
    b.close()
srv.terminate()
print(sum(res),'/',len(res)); raise SystemExit(0 if all(res) else 1)
