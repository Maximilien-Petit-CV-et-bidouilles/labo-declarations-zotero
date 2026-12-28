from commun import *
import subprocess,time,json
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['python3','-m','http.server','8813','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
ok=lambda c,m:print(('OK  ' if c else 'FAIL'),m)
A=lambda:{'creatorType':'author','firstName':'A','lastName':'Passant'}
def it(k,t,flags=None,typ='journalArticle'): return {'key':k,'itemType':typ,'title':t,'date':'2024-01-01','creators':[A()],'flags':flags or {'hal_create':'yes'},'doi':''}
items=[it('KAAAAAA1','La RSE dans les PME'),it('KAAAAAA2','Marketing digital'),it('KAAAAAA3','Climate change and firms',{'hal_create':'yes','ddrs':'no'}),it('KAAAAAA4','Gestion de projet',{'hal_create':'yes','ddrs':'yes'}),it('KAAAAAA5','Finance durable',{'hal_create':'yes','ddrs':'yes'})]
STUB=open(ICI+'/admin.py').read().split('STUB="""')[1].split('"""')[0]
calls=[]; mode={'m':'ok'}; ext=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    def page(w=1280):
        ctx=b.new_context(viewport={'width':w,'height':900}); pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        def route(r):
            u=r.request.url
            if 'identity.netlify.com' in u: return r.fulfill(body=STUB,content_type='application/javascript')
            if not u.startswith('http://localhost:8813'): ext.append(u); return r.abort()
            if 'admin-items' in u: return r.fulfill(json={'count':len(items),'items':items,'fetchedAt':'x'})
            if 'admin-update-status' in u:
                body=json.loads(r.request.post_data); calls.append(body)
                if mode['m']=='fail': return r.fulfill(status=500,json={'error':'x','message':'Zotero a renvoyé une erreur : réessayez dans quelques instants.'})
                k=body['key']; v=body['patch']['ddrs']; it_=[x for x in items if x['key']==k][0]; fl=dict(it_['flags'])
                if v=='auto': fl.pop('ddrs',None)
                else: fl['ddrs']=v
                return r.fulfill(json={'ok':True,'flags':fl})
            return r.continue_()
        pg.route('**/*',route); return pg,errs
    pg,errs=page(); pg.goto('http://localhost:8813/admin.html'); pg.wait_for_timeout(1500); pg.wait_for_selector('#rows td.right'); pg.wait_for_timeout(400)
    cell=lambda t:pg.evaluate("(t)=>[...document.querySelectorAll('#rows tr')].find(r=>r.innerText.includes(t)).querySelector('td[data-label=\"Thème DDRS\"]').innerText.replace(/\\s+/g,' ').trim()",t)
    print('  ',cell('RSE'),'|',cell('Marketing'),'|',cell('Climate'),'|',cell('Gestion'),'|',cell('Finance'))
    ok(cell('RSE').startswith('DDRS suggéré') and 'rse' in cell('RSE'),'suggéré + mots repérés')
    ok(cell('Marketing').startswith('Pas de DDRS') and 'Ajouter' in cell('Marketing'),'pas de DDRS : bouton Ajouter')
    ok(cell('Climate').startswith('DDRS écarté'),'écarté'); ok(cell('Gestion').startswith('DDRS ajouté'),'ajouté à la main'); ok(cell('Finance').startswith('DDRS confirmé'),'confirmé')
    nf=lambda v:pg.evaluate("(v)=>{const s=document.getElementById('filterDdrs');s.value=v;s.dispatchEvent(new Event('change'));return document.querySelectorAll('#rows tr').length}",v)
    ok(nf('todo')==1,'filtre « à valider » : 1'); ok(nf('on')==4,'filtre DDRS actif : 4 (suggéré, ajouté, confirmé… sans écarté) -> '+str(nf('on'))) if False else None
    n_on=nf('on'); ok(n_on==3,'filtre « DDRS (confirmé ou suggéré) » : %d'%n_on)
    ok(nf('confirmed')==2,'filtre confirmé (incl. ajouté) : 2'); ok(nf('excluded')==1,'filtre écarté : 1'); ok(nf('none')==1,'filtre pas de DDRS : 1'); nf('all')
    # actions
    pg.locator('#rows tr',has_text='RSE dans').locator('button[data-ddrs="yes"]').click(); pg.wait_for_timeout(400)
    ok(calls[-1]=={'key':'KAAAAAA1','patch':{'ddrs':'yes'}},'POST : Confirmer'); ok(cell('RSE').startswith('DDRS confirmé'),'ligne mise à jour sans recharger')
    pg.locator('#rows tr',has_text='Marketing').locator('button[data-ddrs="yes"]').click(); pg.wait_for_timeout(400); ok(cell('Marketing').startswith('DDRS ajouté'),'Ajouter')
    pg.locator('#rows tr',has_text='Marketing').locator('button[data-ddrs="auto"]').click(); pg.wait_for_timeout(400); ok(calls[-1]['patch']['ddrs']=='auto' and cell('Marketing').startswith('Pas de DDRS'),'Remettre en automatique')
    pg.locator('#rows tr',has_text='Climate').locator('button[data-ddrs="auto"]').click(); pg.wait_for_timeout(400); ok(cell('Climate').startswith('DDRS suggéré'),'écarté → auto → suggéré')
    pg.locator('#rows tr',has_text='Climate').locator('button[data-ddrs="no"]').click(); pg.wait_for_timeout(400); ok(cell('Climate').startswith('DDRS écarté'),'Écarter')
    mode['m']='fail'; pg.locator('#rows tr',has_text='Gestion de projet').locator('button[data-ddrs="auto"]').click(); pg.wait_for_timeout(400)
    ok('erreur' in pg.inner_text('#msg').lower() or 'Zotero' in pg.inner_text('body'),'échec : message affiché'); ok(cell('Gestion').startswith('DDRS ajouté') and pg.locator('#rows tr',has_text='Gestion de projet').locator('button[data-ddrs]').is_enabled(),'échec : état inchangé, bouton réactivé'); mode['m']='ok'
    pg.click('#reset'); pg.wait_for_timeout(200); ok(pg.input_value('#filterDdrs')=='all','réinitialiser')
    ok(ext==[],'aucune requête externe'); ok(errs==[],'pas d\'erreur JS '+str(errs))
    axe=AXE; pg.evaluate(axe); print('   axe',pg.evaluate("axe.run().then(r=>r.violations.map(v=>v.id+':'+v.nodes.length))"))
    pg.screenshot(path=OUT+'dda.png'); pg.close()
    pg,errs=page(375); pg.goto('http://localhost:8813/admin.html'); pg.wait_for_selector('#rows td.right'); ok(pg.evaluate('document.documentElement.scrollWidth')<=376,'mobile sans débordement'); pg.close()
srv.terminate()
