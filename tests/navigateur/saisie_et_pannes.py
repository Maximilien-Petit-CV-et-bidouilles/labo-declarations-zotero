"""Formulaires : réponse de « Préremplir » visible, rappel HAL après l'envoi, confirmation avant de quitter. Suivi : noms entiers. Contrôle et fiche : « Réessayer »."""
from commun import *
import subprocess,time
from playwright.sync_api import sync_playwright
P=8951; B=f'http://localhost:{P}'
srv=subprocess.Popen(['python3','-m','http.server',str(P),'--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
res=[]
def chk(n,c,i=''): res.append(bool(c)); print('OK  ' if c else 'FAIL',n,'' if c else i)
NOMS=['Chomienne Hervé','Vandenbroucke Philippine','Barthélemy-Deschanel Maximilienne']
def item(k,**x): return {'key':k,'itemType':'journalArticle','title':'Étude inventée du potager '+k,'date':'2025','creators':[{'creatorType':'author','firstName':n.split()[1],'lastName':n.split()[0]} for n in NOMS],'publicationTitle':'Revue inventée','language':'fr','doi':'10.1/'+k,'issn':'','tex':{},'flags':{},'zoteroUrl':'https://www.zotero.org/groups/1/items/'+k,**x}
ITEMS=[item('K1'),item('K2',flags={'hal_create':'yes'})]
def page(b,url,w=1280,crossref=None,panne=None):
    pg=b.new_page(viewport={'width':w,'height':800}); pg.errs=[]; pg.dlg=[]; pg.sent=[]; pg.panne=panne; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
    pg.on('dialog',lambda d:(pg.dlg.append(d.type),d.dismiss()))
    def route(r):
        u=r.request.url
        if 'api.crossref.org' in u: return r.fulfill(json={'message':crossref}) if crossref else r.fulfill(status=404,body='')
        if not u.startswith(B): return r.abort()
        if 'public-suivi' in u:
            if pg.panne=='500': return r.fulfill(status=502,body='<html>')
            if pg.panne=='net': return r.abort()
            return r.fulfill(json={'items':ITEMS})
        if 'zotero-create-item' in u: pg.sent.append(1); return r.fulfill(json={'ok':True,'key':'K','url':'https://www.zotero.org/users/1/items/K'})
        if 'attente-etat' in u: return r.fulfill(json={'on':False})
        if 'hal-check' in u: return r.fulfill(json={'matches':{}})
        if 'functions/' in u: return r.fulfill(json={'items':[]})
        r.continue_()
    pg.route('**/*',route); pg.goto(B+url); pg.wait_for_timeout(500); return pg
vu=lambda pg,s:pg.evaluate("s=>{const r=document.querySelector(s).getBoundingClientRect();return r.height>0&&r.top>=0&&r.bottom<=innerHeight}",s)
fits=lambda pg:pg.evaluate('document.documentElement.scrollWidth<=innerWidth')
def ax(pg): pg.add_script_tag(content=AXE); return pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id+" "+v.nodes[0].target))')
T=lambda pg,s:' '.join(pg.inner_text(s).split())
def remplit(pg,conf):
    pg.fill('[name=title]','Planifier le potager collectif en temps de crise'); pg.fill('#authors-list input[placeholder="Nom *"]','Durand'); pg.select_option('#declarant',index=1); pg.select_option('[name=optHal]','yes'); pg.select_option('[name=optComms]','no'); pg.select_option('[name=language]','fr')
    if conf:
        pg.fill('[name=conferenceName]','Colloque inventé'); pg.fill('[name=city]','Lyon'); pg.select_option('[name=country]','FR'); pg.fill('[name=startDate]','2026-05-04')
        for n in ('audience','peer','invited','proceedings'): pg.select_option(f'[name={n}]',index=1)
    else: pg.select_option('[name=pubType]','book'); pg.fill('[name=date]','2024'); pg.fill('[name=publisher]','Presses imaginaires'); pg.fill('[name=place]','Paris')
hal=lambda pg,s:pg.evaluate("s=>{HalStatus.run=async()=>new Map(s?[['new',{s,url:'https://hal.science/hal-01234567'}]]:[])}",s)
def quitte(pg): pg.dlg.clear(); pg.evaluate("setTimeout(()=>location.reload(),0)"); pg.wait_for_timeout(700); return list(pg.dlg)
try:
  with sync_playwright() as p:
    b=p.chromium.launch()
    # 8. Préremplir
    for w in (1280,375,320):
        pg=page(b,'/publication.html',w); pg.select_option('[name=pubType]','journalArticle'); aide=T(pg,'#doi-hint'); pg.fill('#doi','10.1234/inconnu'); pg.click('#doi-prefill'); pg.wait_for_function("document.getElementById('doi-hint').textContent.includes('Aucune information')")
        chk(f'DOI inconnu {w} : message visible sous le champ',vu(pg,'#doi-hint') and T(pg,'#pub-status')=='' and fits(pg),T(pg,'#doi-hint')); pg.screenshot(path=OUT+f'doi{w}.png')
        if w==1280: v=ax(pg); chk('axe DOI',v==[],v)
        pg.fill('#doi','10.1234/autre'); chk(f'nouvelle saisie {w} : l’aide revient',T(pg,'#doi-hint')==aide)
    pg=page(b,'/publication.html',crossref={'title':['Un titre inventé'],'type':'journal-article','author':[{'given':'Marie','family':'Durand'}],'container-title':['Revue inventée'],'DOI':'10.1234/ok'}); pg.select_option('[name=pubType]','journalArticle'); pg.fill('#doi','10.1234/ok'); pg.click('#doi-prefill'); pg.wait_for_function("document.getElementById('doi-hint').textContent.includes('récupérées')"); chk('DOI connu : prérempli',pg.input_value('[name=title]')=='Un titre inventé' and vu(pg,'#doi-hint')); chk('prérempli : quitter demande confirmation',quitte(pg)==['beforeunload'],pg.dlg)
    pg=page(b,'/publication.html'); pg.select_option('[name=pubType]','journalArticle'); pg.fill('#doi','abc'); pg.click('#doi-prefill'); chk('DOI invalide : une seule erreur, sous le champ','DOI invalide' in T(pg,'#err-doi'))
    # 9 et 11. rappel HAL, quitter
    for f in ('publication','conference'):
        c=f=='conference'; pg=page(b,f'/{f}.html'); pg.select_option('#declarant',index=1); chk(f+' : rien saisi, on quitte sans question',quitte(pg)==[],pg.dlg)
        pg.fill('[name=title]','Potager'); chk(f+' : saisie commencée, confirmation',quitte(pg)==['beforeunload'] and pg.input_value('[name=title]')=='Potager',pg.dlg); pg.fill('[name=title]',''); chk(f+' : saisie effacée, pas de question',quitte(pg)==[],pg.dlg)
        remplit(pg,c); hal(pg,'coll'); pg.click('form button[type=submit]'); pg.wait_for_selector('#done:not([hidden])'); pg.wait_for_timeout(700); t=T(pg,'#done-hal') if pg.is_visible('#done-hal') else ''
        chk(f+' : rappel HAL après l’envoi','collection du laboratoire' in t and pg.locator('#done-hal a').count()==1 and ('donc inutile' in t)==(not c) and vu(pg,'#done-hal'),t); v=ax(pg); chk(f+' axe',v==[],v); pg.screenshot(path=OUT+f'hal-{f}.png')
        for w in (375,320): pg.set_viewport_size({'width':w,'height':800}); chk(f'{f} rappel {w}',fits(pg)); pg.screenshot(path=OUT+f'hal-{f}{w}.png')
        chk(f+' : envoyé, on quitte sans question',quitte(pg)==[],pg.dlg)
        remplit(pg,c); hal(pg,None); pg.click('form button[type=submit]'); pg.wait_for_selector('#done:not([hidden])'); chk(f+' : pas de rappel sans notice HAL',pg.is_hidden('#done-hal'))
        pg.click('#done-same'); chk(f+' : mêmes auteurs, rien à perdre',pg.input_value('#authors-list input[placeholder="Nom *"]')=='Durand' and quitte(pg)==[],pg.dlg)
        chk(f+' JS',pg.errs==[],pg.errs)
    # 10. noms du Suivi : chaque mot tient sur une seule ligne
    COUPE="""()=>[...document.querySelectorAll('#rows td.auth')].flatMap(td=>{const w=document.createTreeWalker(td,4),o=[];let n;while(n=w.nextNode())for(const m of n.data.matchAll(/[^\\s,-]+/g)){const r=document.createRange();r.setStart(n,m.index);r.setEnd(n,m.index+m[0].length);if(new Set([...r.getClientRects()].map(x=>Math.round(x.top))).size>1)o.push(m[0])}return o})"""
    for w in (1280,1024,768,375,320):
        pg=page(b,'/suivi.html',w); pg.wait_for_selector('#rows td.auth'); c=pg.evaluate(COUPE); chk(f'Suivi {w} : noms entiers',c==[] and 'Chomienne' in T(pg,'#rows') and fits(pg),(c,fits(pg))); pg.locator('#rows').scroll_into_view_if_needed(); pg.screenshot(path=OUT+f'suivi{w}.png',full_page=True)
    # 12. pannes
    for url,ok in (('/controle.html','#cards button'),('/chercheur.html?nom=Adrien%20Passant','#pubs h2')):
        for w in (1280,375,320):
            pg=page(b,url,w,panne='500'); chk(f'{url} {w} : panne annoncée, visible','le serveur a renvoyé une erreur' in T(pg,'#loadError') and vu(pg,'#retry') and fits(pg),T(pg,'#loadError')); pg.screenshot(path=OUT+f'panne-{url[1:5]}{w}.png')
            if w==1280: v=ax(pg); chk(url+' axe',v==[],v)
            pg.panne='net'; pg.click('#retry'); pg.wait_for_function("document.getElementById('loadErrorText').textContent.includes('connexion')"); pg.panne=None; pg.click('#retry'); pg.wait_for_selector(ok); chk(f'{url} {w} : réessayer',pg.is_hidden('#loadError')); chk(f'{url} {w} JS',pg.errs==[],pg.errs)
    b.close()
finally: srv.terminate()
print('TOTAL',sum(res),'/',len(res)); sys.exit(res.count(False)>0)
