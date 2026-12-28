from commun import *
import json
src=open(ICI+'/import_cv.py',encoding='utf-8').read(); head=src[:src.index("try:\n  with sync_playwright")].replace('P=8901','P=8906'); exec(head)
DROP="""async([b64,name,n])=>{const u=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));const d=new DataTransfer();for(let i=0;i<(n||1);i++)d.items.add(new File([u],name));const o={dataTransfer:d,bubbles:true,cancelable:true};const over=new DragEvent('dragover',o);document.body.dispatchEvent(over);const z=document.getElementById('card-load').classList.contains('is-drop');const e=new DragEvent('drop',o);document.body.dispatchEvent(e);return [over.defaultPrevented,z,e.defaultPrevented]}"""
import base64
b64=lambda f:base64.b64encode(open(f,'rb').read()).decode()
done=lambda pg:(pg.wait_for_timeout(150),pg.wait_for_function("!document.getElementById('analyse').disabled",timeout=60000),pg.wait_for_timeout(200))
try:
  with sync_playwright() as p:
    b=p.chromium.launch(); pg=page(b); T=lambda s: pg.locator('#rows tr',has_text=s).first; reqs=[]; pg.on('request',lambda r:reqs.append((r.method,r.url,r.post_data or '')))
    v=ax(pg); chk('axe',v==[],v); pg.locator('#card-load').screenshot(path=OUT+'wd1.png')
    pg.set_input_files('#file',word('cv-page-web','simple')); done(pg); t=pg.inner_text('#load-status'); chk('23 lues','23 publications lues dans cv-page-web_simple.docx' in t,t); chk('même résultat que le collage','Recherche terminée : 5 prêtes, 17 à relire' in pg.inner_text('#cv-search-text'),pg.inner_text('#cv-search-text')); chk('fichier jamais envoyé',not any('PK' in x[2][:4] or 'docx' in x[2] for x in reqs) and not any('@exemple' in x[2] for x in reqs))
    t=T('Petit-déjeuner').inner_text(); chk('lien caché lu','10.1000/rasi.007.0009' in t and 'p. 65-74' in t.replace('\u00a0',' '),t); chk('JS',pg.errs==[],pg.errs)
    # un collage ensuite l'emporte sur le fichier
    pg.fill('#paste','Durand, M. (2020). Un article collé ensuite. Revue A, 1(1), 2-9.'); chk('fichier oublié',pg.evaluate("document.getElementById('file').files.length")==0); pg.click('#analyse'); done(pg); chk('collage analysé',pg.locator('#rows tr').count()==1)
    # refus expliqués
    for name,data,msg in [('vieux.doc',b'\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1'+b'0'*600,'Ancien format Word'),('cv.pdf',b'%PDF-1.7 abc','PDF n’a pas pu être lu'),('t.xlsx',b'PK\x03\x04'+b'0'*100,'pas un document Word'),('casse.docx',open(word('cv-page-web','simple'),'rb').read()[:9000],'pas un document Word')]:
        pg.set_input_files('#file',{'name':name,'mimeType':'application/octet-stream','buffer':data}); pg.wait_for_timeout(200); t=pg.inner_text('#load-status'); chk('refus '+name,msg in t and pg.evaluate("document.getElementById('file').files.length")==0,t)
    v=ax(pg); chk('axe refus',v==[],v)
    # CSV et BibTeX comme avant
    pg.set_input_files('#file',{'name':'t.csv','mimeType':'text/csv','buffer':'type;titre;auteurs;annee;revue\narticle;Un titre;Durand, Marie;2020;Revue é'.encode('cp1252')}); done(pg); chk('CSV Windows',pg.locator('#rows tr').count()==1 and 'Windows-1252' in pg.inner_text('#load-status'),pg.inner_text('#load-status'))
    # glisser-déposer
    r=pg.evaluate(DROP,[b64(word('cv-styles','puces')),'Mon CV <b>.docx',1]); done(pg); chk('dépôt',r==[True,True,True] and '22 publications lues' in pg.inner_text('#load-status') and '<b>' in pg.inner_text('#load-status'),(r,pg.inner_text('#load-status'))); pg.wait_for_timeout(400); chk('surlignage retiré',not pg.evaluate("document.getElementById('card-load').classList.contains('is-drop')"))
    r=pg.evaluate(DROP,[b64(word('cv-styles','puces')),'a.docx',2]); pg.wait_for_timeout(200); chk('un seul fichier','un seul fichier' in pg.inner_text('#load-status'))
    r=pg.evaluate("()=>{const d=new DataTransfer();d.setData('text/plain','x');const e=new DragEvent('dragover',{dataTransfer:d,bubbles:true,cancelable:true});document.body.dispatchEvent(e);return e.defaultPrevented}"); chk('texte glissé : laissé au navigateur',r is False)
    # Word sans publication ; navigateur sans décompression
    import subprocess; subprocess.run(['python3','-c',"import docx;d=docx.Document();d.add_paragraph('titre;auteurs');d.add_paragraph('Une lettre sans publication.');d.save(__import__('sys').argv[1])",OUT+'lettre.docx']); pg.set_input_files('#file',OUT+'lettre.docx'); done(pg); chk('rien trouvé','Aucune publication trouvée dans lettre.docx' in pg.inner_text('#load-status'),pg.inner_text('#load-status'))
    pg.evaluate("delete window.DecompressionStream"); pg.set_input_files('#file',word('cv-styles','simple')); pg.wait_for_timeout(300); chk('navigateur ancien','trop ancien' in pg.inner_text('#load-status'),pg.inner_text('#load-status')); chk('JS fin',pg.errs==[],pg.errs)
    pg=page(b,320); chk('320',pg.evaluate('document.documentElement.scrollWidth<=innerWidth')); pg.set_input_files('#file',word('cv-page-web','puces')); done(pg); chk('320 Word',pg.locator('#rows tr').count()==23 and pg.evaluate('document.documentElement.scrollWidth<=innerWidth')); v=ax(pg); chk('axe 320',v==[],v)
    b.close()
finally: S.terminate()
print('TOTAL',sum(res),'/',len(res))
