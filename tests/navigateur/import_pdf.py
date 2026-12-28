from commun import *
import json, base64
src=open(ICI+'/import_cv.py',encoding='utf-8').read(); head=src[:src.index("try:\n  with sync_playwright")].replace('P=8901','P=8912'); exec(head)
done=lambda pg:(pg.wait_for_timeout(150),pg.wait_for_function("!document.getElementById('analyse').disabled",timeout=60000),pg.wait_for_timeout(200))
status=lambda pg:pg.inner_text('#load-status')
try:
  with sync_playwright() as p:
    b=p.chromium.launch(); pg=page(b); T=lambda s: pg.locator('#rows tr',has_text=s).first; reqs=[]; pg.on('request',lambda r:reqs.append((r.url,r.post_data or '')))
    chk('lecteur PDF absent tant qu’il ne sert pas',not pg.evaluate("performance.getEntriesByType('resource').some(r=>r.name.includes('/vendor/pdf'))")); v=ax(pg); chk('axe',v==[],v); pg.locator('#card-load').screenshot(path=OUT+'pdf1.png')
    pg.set_input_files('#file',en_pdf(b,'cv-page-web','simple')); done(pg); t=status(pg)
    chk('23 lues','23 publications lues dans cv-page-web_simple.pdf' in t and 'comparez ce nombre' in t,t); chk('même résultat que le collage','Recherche terminée : 5 prêtes, 17 à relire' in pg.inner_text('#cv-search-text'),pg.inner_text('#cv-search-text'))
    t=T('Petit-déjeuner').inner_text(); chk('lien caché lu','10.1000/rasi.007.0009' in t and 'p. 65-74' in t.replace('\u00a0',' '),t)
    chk('fichier jamais envoyé',not any('%PDF' in x[1] or '.pdf' in x[1] or '@exemple' in x[1] for x in reqs)); chk('lecteur hébergé sur le site',sum('/assets/vendor/pdf' in x[0] for x in reqs)==2,[x[0] for x in reqs if 'pdf' in x[0]]); v=ax(pg); chk('axe après lecture',v==[],v); pg.screenshot(path=OUT+'pdf2.png')
    for forme in ('serre','retrait','deux_colonnes'):
        pg=page(b); pg.set_input_files('#file',en_pdf(b,'cv-page-web',forme)); done(pg); chk('forme '+forme,'23 publications lues' in status(pg),status(pg)); chk('JS '+forme,pg.errs==[],pg.errs)
    # refus expliqués : page numérisée, fichier abîmé, lecteur introuvable
    x=b.new_page(); x.set_content('<svg width="300" height="300"><rect width="300" height="300"/></svg>'); x.pdf(path=OUT+'image.pdf'); x.close()
    pg=page(b); pg.set_input_files('#file',OUT+'image.pdf'); done(pg); chk('refus image','que des images' in status(pg),status(pg)); chk('champ vidé',pg.evaluate("document.getElementById('file').files.length")==0)
    pg.set_input_files('#file',{'name':'casse.pdf','mimeType':'application/pdf','buffer':b'%PDF-1.7 abc'}); done(pg); chk('refus abîmé','n’a pas pu être lu' in status(pg),status(pg)); v=ax(pg); chk('axe refus',v==[],v)
    pg=page(b); pg.route('**/vendor/pdf-*',lambda r:r.abort()); pg.set_input_files('#file',OUT+'image.pdf'); done(pg); chk('lecteur introuvable','n’a pas pu se charger' in status(pg),status(pg)); chk('bouton rendu',pg.is_enabled('#analyse'))
    # téléphone
    for w in (375,320):
        pg=page(b,w); pg.set_input_files('#file',OUT+'cv-page-web_simple.pdf'); done(pg); chk(f'{w}',pg.locator('#rows tr').count()==23 and pg.evaluate('document.documentElement.scrollWidth<=innerWidth')); pg.evaluate("document.getElementById('card-load').scrollIntoView()"); pg.wait_for_timeout(500); pg.screenshot(path=OUT+f'pdf{w}.png'); v=ax(pg); chk(f'axe {w}',v==[],v)
    b.close()
finally: S.terminate()
print('TOTAL',sum(res),'/',len(res))
