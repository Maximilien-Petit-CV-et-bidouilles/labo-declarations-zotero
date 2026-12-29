from commun import *
import subprocess,time,json
from playwright.sync_api import sync_playwright
P=8841
srv=subprocess.Popen(['python3','-m','http.server',str(P),'--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
axe=AXE
res=[]
def chk(n,c,i=''): res.append(bool(c)); print('OK  ' if c else 'FAIL',n,'' if c else i)
WID="window.netlifyIdentity={_h:{},on(e,f){this._h[e]=f},init(){this._h.init&&this._h.init({email:'a@b.fr',jwt:async()=>'t',token:{access_token:'t'}})},open(){},close(){},logout(){},currentUser(){return {email:'a@b.fr',jwt:async()=>'t',token:{access_token:'t'}}},refresh:async()=>'t'};"
with sync_playwright() as p:
    b=p.chromium.launch()
    def page(u,health=None,w=1280):
        pg=b.new_page(viewport={'width':w,'height':900}); pg.errs=[]; pg.sent=[]; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
        def route(r):
            x=r.request.url
            if 'identity.netlify.com' in x: return r.fulfill(content_type='application/javascript',body=WID)
            if x.startswith('http://localhost:%d'%P):
                if 'admin-backup?list' in x: return r.fulfill(json={'backups':['zotero-2026-12-26.json.gz'] if health and health['state']!='none' else [],'health':health})
                if 'admin-items' in x: return r.fulfill(json={'items':[],'count':0,'complete':True})
                if 'zotero-' in x and r.request.method=='POST': pg.sent.append(x); return r.fulfill(json={'ok':True,'key':'K','url':''})
                if 'public-suivi' in x or 'check-doublon' in x: return r.fulfill(json={'items':[]})
                if 'hal-check' in x: return r.fulfill(json={'matches':{},'docs':[]})
                return r.continue_()
            r.abort()
        pg.route('**/*',route); pg.goto('http://localhost:%d/%s'%(P,u)); pg.wait_for_timeout(1200); return pg
    def ax(pg): pg.add_script_tag(content=axe); return pg.evaluate('axe.run().then(r=>r.violations.map(v=>v.id))')
    for st,vis in (('ok',False),('late',True),('incomplete',True),('drop',True),('none',True)):
        for w in (1280,320):
            pg=page('admin.html',{'state':st,'latest':'2026-12-26' if st!='none' else '','count':10,'before':134},w); v=pg.locator('#backupAlert').is_visible(); chk(f'admin {st} {w}',v==vis, pg.inner_text('body')[:300])
            if vis: print('    ',pg.inner_text('#backupAlert')); a=ax(pg); chk('  axe',a==[],a); chk('  déborde pas',pg.evaluate('document.documentElement.scrollWidth<=innerWidth'))
            if st=='late' and w==1280: pg.screenshot(path=OUT+'l5_admin.png')
            chk('  JS',pg.errs==[],pg.errs)
    for u in ('publication.html','conference.html'):
        pg=page(u); f=pg.locator('form').first
        pg.fill('[name=title]','x'*501); pg.fill('[name=abstract]','y'*10001); pg.fill('[name=extra]','z'*3001); pg.locator('[name=extra]').blur()
        f.evaluate('f=>f.requestSubmit()'); pg.wait_for_timeout(400)
        for n,t in (('title','Titre trop long'),('abstract','Résumé trop long'),('extra','Notes trop longues')): chk(f'{u} {n}', t in (pg.text_content('#err-'+n) or ''), pg.text_content('#err-'+n))
        chk(f'{u} rien envoyé', pg.sent==[]); chk(f'{u} saisie intacte', len(pg.input_value('[name=title]'))==501); chk(f'{u} JS',pg.errs==[],pg.errs)
    pg=page('import.html')
    bib="@article{a,title={Un titre correct ici},author={Dupont, Jean and others},journal={R},year={2024}}\n@article{b,title={Titre avec date fausse},author={Martin, Paul},journal={R},date={2024-02-31}}\n@article{c,title={"+'x'*600+"},author={Martin, Paul},journal={R},year={2024}}"
    pg.locator('textarea').first.fill(bib); pg.get_by_role('button',name='Analyser').click(); pg.wait_for_timeout(1500)
    t=pg.inner_text('main'); [chk('import : '+k, k in t, t[-900:]) for k in ('and others','date impossible','titre trop long')]; chk('import JS',pg.errs==[],pg.errs)
    b.close()
srv.terminate(); print('TOTAL',sum(res),'/',len(res))
