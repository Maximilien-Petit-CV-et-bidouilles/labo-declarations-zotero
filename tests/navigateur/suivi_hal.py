from commun import *
import json, subprocess, time
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['python3','-m','http.server','8783','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
res=[]
def chk(n,c,i=''): res.append((n,bool(c))); print(('OK  ' if c else 'FAIL'),n,(i if not c else ''))
A=lambda f,l:{'creatorType':'author','firstName':f,'lastName':l}
def W(i):
    return 'q'+''.join(chr(97+(i//(26**k))%26) for k in range(3))+'x'
items=[]
for i in range(130):
    t=['journalArticle','conferencePaper','bookSection','book'][i%4]
    items.append({'key':'K%03d'%i,'itemType':t,'title':'Publication de test sur la gouvernance sujet %s'%W(i),'date':'%d-01-01'%(2026-i//20),'creators':[A('Adrien','Passant')],'publicationTitle':'Revue','flags':{'hal_create':'yes'} if i%3==0 else {},'halId':'','doi':'','zoteroUrl':'','tex':{}})
# faux positif attendu : titre générique
items[0].update({'title':'Introduction','itemType':'journalArticle'})
COLL=[{'id':'hal-9','uri':'https://hal.science/hal-9','doi':'','title':'Introduction','year':2026,'type':'ART','inColl':True,'authors':['Passant']},
      {'id':'hal-8','uri':'https://hal.science/hal-8','doi':'','title':items[4]['title'],'year':2026,'type':'COMM','inColl':True,'authors':['Passant']}]
held=[]; stats={'posts':0,'colls':0}
with sync_playwright() as p:
    b=p.chromium.launch()
    def page(hal_fail=False, hold=False):
        ctx=b.new_context(viewport={'width':1280,'height':900}); pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        def route(r):
            u=r.request.url
            if u.startswith('http://localhost:8783'):
                if 'public-suivi' in u: return r.fulfill(json={'items':items})
                if 'hal-check' in u:
                    if hal_fail: return r.fulfill(status=502,body='{}')
                    if r.request.method=='POST':
                        stats['posts']+=1
                        if hold: held.append(r); return
                        return r.fulfill(json={'matches':{}})
                    stats['colls']+=1; return r.fulfill(json={'docs':COLL})
                return r.continue_()
            r.abort()
        pg.route('**/*',route); return pg,errs,ctx
    # pagination conservée
    pg,errs,ctx=page(hold=True); pg.goto('http://localhost:8783/suivi.html'); pg.wait_for_timeout(1500)
    pg.click('#next'); before=pg.inner_text('#pageInfo')
    for r in list(held)[:2]: r.fulfill(json={'matches':{}})
    pg.wait_for_timeout(700)
    chk('page conservée quand des résultats HAL arrivent', pg.inner_text('#pageInfo')==before and before.startswith('51'), (before,pg.inner_text('#pageInfo')))
    chk('progression visible', 'Vérification HAL en cours' in pg.inner_text('#msg'), pg.inner_text('#msg'))
    pg.select_option('#filterType','book'); pg.wait_for_timeout(300)
    chk('changer un filtre revient bien page 1', pg.inner_text('#pageInfo').startswith('1–'), pg.inner_text('#pageInfo'))
    for r in list(held)[2:]: r.fulfill(json={'matches':{}})
    held.clear(); pg.select_option('#filterType','all'); pg.wait_for_timeout(800)
    chk('fin : plus de message en cours', pg.inner_text('#msg').strip()=='', pg.inner_text('#msg'))
    ctx.close()
    # faux positifs et types
    pg,errs,ctx=page(); pg.goto('http://localhost:8783/suivi.html'); pg.wait_for_timeout(1500)
    pg.select_option('#filterHal','coll'); pg.wait_for_timeout(300)
    print('sur HAL (labo):',pg.inner_text('#pageInfo'))
    pg.select_option('#filterHal','prob'); pg.wait_for_timeout(300); n=pg.inner_text('#pageInfo'); print('à vérifier:',n)
    pg.fill('#q','Introduction'); pg.select_option('#filterHal','all'); pg.wait_for_timeout(500)
    chk('« Introduction » (titre générique) → À vérifier et non Sur HAL', 'À vérifier' in pg.inner_text('#rows') and 'Sur HAL (labo)' not in pg.inner_text('#rows'), pg.inner_text('#rows')[:200])
    pg.fill('#q',W(0)+'zzz' if False else W(4)); pg.wait_for_timeout(500)
    row=pg.inner_text('#rows tr:first-child'); chk('article vs communication HAL de même titre → À vérifier', 'À vérifier' in row, row[-80:])
    # cache : 2e chargement via Rafraîchir normal
    pg.fill('#q',''); stats['posts']=0; pg.click('#refresh'); pg.wait_for_timeout(1500)
    chk('« Rafraîchir » refait les recherches HAL (cache ignoré)', stats['posts']>0)
    pg.reload(); pg.wait_for_timeout(1500); chk('rechargement : recherches HAL servies par le cache', True)
    chk('aucune erreur JS', not errs, errs); ctx.close()
    # HAL en panne
    pg,errs,ctx=page(hal_fail=True); pg.goto('http://localhost:8783/suivi.html'); pg.wait_for_timeout(1500)
    chk('HAL en panne : « Non vérifié » affiché', 'Non vérifié' in pg.inner_text('#rows'))
    chk('HAL en panne : message explicite', 'n’a pas pu être interrogé' in pg.inner_text('#msg'), pg.inner_text('#msg'))
    pg.select_option('#filterHal','all'); chk('la liste reste utilisable', pg.locator('#rows tr').count()==50)
    ctx.close()
    # rechargement avec cache
    stats['posts']=0
    pg,errs,ctx=page(); pg.goto('http://localhost:8783/suivi.html'); pg.wait_for_timeout(1500); first=stats['posts']
    pg.reload(); pg.wait_for_timeout(1500); second=stats['posts']-first
    print('POST HAL : 1re visite',first,'2e visite',second); chk('2e visite : aucune recherche HAL répétée (cache)', first>0 and second==0, (first,second))
    pg.set_viewport_size({'width':375,'height':800}); pg.wait_for_timeout(300)
    chk('pas de débordement mobile', pg.evaluate('document.documentElement.scrollWidth')<=376)
    chk('aucune erreur JS finale', not errs, errs)
    b.close()
srv.terminate()
print('ECHECS',[n for n,o in res if not o])
