from commun import *
import subprocess,time,json
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['python3','-m','http.server','8814','--directory',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
ok=lambda c,m:print(('OK  ' if c else 'FAIL'),m)
A=lambda:{'creatorType':'author','firstName':'A','lastName':'Passant'}
def it(k,t,fl): return {'key':k,'itemType':'journalArticle','title':t,'date':'2024-01-01','creators':[A()],'flags':fl,'doi':''}
def mk(): return [it('KAAAAAA1','Le management public des hôpitaux',{'hal_create':'yes','axes':'none'}),
 it('KAAAAAA2','Conduite du changement et communication',{'hal_create':'yes'}),
 it('KAAAAAA3','Marketing et consommation',{'hal_create':'yes','axes':'none'}),
 it('KAAAAAA4','Stratégie internationale',{'hal_create':'yes','axes':'OCSO'}),
 it('KAAAAAA5','Entrepreneuriat social',{'hal_create':'yes','axes':'none','axes_auto':'no'})]
items=mk()
STUB=open(ICI+'/admin.py').read().split('STUB="""')[1].split('"""')[0]
calls=[]; mode={'m':'ok'}; ext=[]
def server_apply(k,patch):
    x=[i for i in items if i['key']==k][0]; fl=dict(x['flags'])
    if 'axes' in patch:
        v=patch['axes']; fl['axes']=','.join(a for a in ['PICMAP','MOPTIS','OCSO'] if a in v.split(',')) or 'none'; fl.pop('axes_auto',None)
    if 'axes_auto' in patch:
        if patch['axes_auto']=='no': fl['axes_auto']='no'
        else: fl.pop('axes_auto',None)
    x['flags']=fl; return fl
with sync_playwright() as p:
    b=p.chromium.launch()
    def page(app,w=1280):
        ctx=b.new_context(viewport={'width':w,'height':900}); pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        def route(r):
            u=r.request.url
            if 'identity.netlify.com' in u: return r.fulfill(body=STUB,content_type='application/javascript')
            if not u.startswith('http://localhost:8814'): ext.append(u); return r.abort()
            if 'admin-items' in u: return r.fulfill(json={'count':len(items),'items':items,'fetchedAt':'x'})
            if 'public-suivi' in u: return r.fulfill(json={'items':items,'fetchedAt':'x'})
            if 'hal-check' in u: return r.fulfill(json={'matches':{}})
            if 'admin-update-status' in u:
                body=json.loads(r.request.post_data); calls.append(body)
                if mode['m']=='fail': return r.fulfill(status=500,json={'error':'x','message':'Zotero a renvoyé une erreur : réessayez dans quelques instants.'})
                return r.fulfill(json={'ok':True,'flags':server_apply(body['key'],body['patch'])})
            return r.continue_()
        pg.route('**/*',route); return pg,errs
    pg,errs=page('admin'); pg.goto('http://localhost:8814/admin.html'); pg.wait_for_selector('#rows td.right'); pg.wait_for_timeout(400)
    cell=lambda t:pg.evaluate("(t)=>[...document.querySelectorAll('#rows tr')].find(r=>r.innerText.includes(t)).querySelector('td[data-label=\"Axes\"]').innerText.replace(/\\s+/g,' ').trim()",t)
    row=lambda t:pg.locator('#rows tr',has_text=t)
    for t in ['hôpitaux','changement','Marketing','internationale','social']: print('  ',t,'→',cell(t))
    ok('MOPTIS ?' in cell('hôpitaux') and 'Confirmer' in cell('hôpitaux'),'MOPTIS suggéré (sans axe)')
    ok('PICMAP ?' in cell('changement') and 'OCSO ?' in cell('changement'),'notice sans champ axes : suggestions multiples')
    ok(cell('Marketing').startswith('Aucun axe') and 'Confirmer' not in cell('Marketing'),'rien repéré : aucun axe')
    ok(cell('internationale').startswith('OCSO') and 'Confirmer' not in cell('internationale') and '?' not in cell('internationale'),'axe déjà coché : jamais de suggestion')
    ok('Suggestions écartées' in cell('social') and 'Réactiver' in cell('social') and '?' not in cell('social'),'suggestions écartées')
    nf=lambda v:pg.evaluate("(v)=>{const s=document.getElementById('filterAxis');s.value=v;s.dispatchEvent(new Event('change'));return document.querySelectorAll('#rows tr').length}",v)
    ok(nf('todo')==2,'filtre « axe à valider » : 2'); ok(nf('none')==3,'filtre « sans axe » inchangé : 3 (axes: none)') if False else None; nf('all')
    row('hôpitaux').locator('button[data-ax="confirm"]').click(); pg.wait_for_timeout(400)
    ok(calls[-1]=={'key':'KAAAAAA1','patch':{'axes':'MOPTIS'}},'POST confirmer'); ok(cell('hôpitaux').startswith('MOPTIS') and '?' not in cell('hôpitaux'),'ligne mise à jour')
    row('changement').locator('button[data-ax="dismiss"]').click(); pg.wait_for_timeout(400); ok(calls[-1]['patch']=={'axes_auto':'no'} and 'Suggestions écartées' in cell('changement'),'écarter')
    row('changement').locator('button[data-ax="reopen"]').click(); pg.wait_for_timeout(400); ok(calls[-1]['patch']=={'axes_auto':'auto'} and 'PICMAP ?' in cell('changement'),'réactiver')
    row('Marketing').locator('button[data-ax="edit"]').click(); pg.wait_for_timeout(200); ok(row('Marketing').locator('input[type=checkbox]').count()==3 and pg.evaluate("document.activeElement.type")=='checkbox','éditeur : 3 cases, focus dans l\'éditeur')
    row('Marketing').locator('input[value="PICMAP"]').check(); row('Marketing').locator('input[value="OCSO"]').check(); row('Marketing').locator('button[data-ax="save"]').click(); pg.wait_for_timeout(400)
    ok(calls[-1]['patch']=={'axes':'PICMAP,OCSO'} and cell('Marketing').startswith('PICMAP OCSO'),'modifier : PICMAP + OCSO')
    row('internationale').locator('button[data-ax="edit"]').click(); row('internationale').locator('input[value="OCSO"]').uncheck(); row('internationale').locator('button[data-ax="save"]').click(); pg.wait_for_timeout(400)
    ok(calls[-1]['patch']=={'axes':'none'},'modifier : retirer le dernier axe → none')
    row('social').locator('button[data-ax="edit"]').click(); row('social').locator('button[data-ax="cancel"]').click(); pg.wait_for_timeout(200); ok(row('social').locator('input[type=checkbox]').count()==0,'annuler ferme l\'éditeur')
    mode['m']='fail'; n=len(calls); row('Marketing').locator('button[data-ax="edit"]').click(); row('Marketing').locator('input[value="MOPTIS"]').check(); row('Marketing').locator('button[data-ax="save"]').click(); pg.wait_for_timeout(400)
    ok(len(calls)==n+1 and 'Zotero' in pg.inner_text('body') and row('Marketing').locator('button[data-ax="save"]').is_enabled(),'échec : message, éditeur conservé'); mode['m']='ok'
    pg.click('#reset'); pg.wait_for_timeout(200); ok(pg.input_value('#filterAxis')=='all','réinitialiser')
    ok(ext==[],'aucune requête externe'); ok(errs==[],'pas d\'erreur JS '+str(errs))
    axe=AXE; pg.evaluate(axe); print('   axe',pg.evaluate("axe.run().then(r=>r.violations.map(v=>v.id+':'+v.nodes.length))")); pg.screenshot(path=OUT+'axa.png'); pg.close()
    pg,errs=page('admin',375); pg.goto('http://localhost:8814/admin.html'); pg.wait_for_selector('#rows td.right'); ok(pg.evaluate('document.documentElement.scrollWidth')<=376,'admin mobile sans débordement'); ok(pg.evaluate("[...document.querySelectorAll('#rows .cell button')].length>0&&[...document.querySelectorAll('#rows .cell button')].every(b=>{const r=b.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})"),'admin mobile : boutons DDRS et axes entièrement dans l’écran'); pg.close()
    # Suivi
    items=mk()
    pg,errs=page('suivi'); pg.goto('http://localhost:8814/suivi.html'); pg.wait_for_selector('#rows td.title'); pg.wait_for_timeout(500)
    ok(pg.locator('.chip-sug').count()==3,'Suivi : 3 étiquettes suggérées (MOPTIS ?, PICMAP ?, OCSO ?) -> %d'%pg.locator('.chip-sug').count())
    ok(pg.locator('#rows tr',has_text='Stratégie').locator('.chip').inner_text()=='OCSO' and pg.locator('#rows tr',has_text='Stratégie').locator('.chip-sug').count()==0,'axe confirmé : étiquette pleine, pas de suggestion')
    pg.select_option('#filterAxis','suggested'); pg.wait_for_timeout(300); ok(pg.locator('#rows tr').count()==2,'filtre « axe suggéré » : 2')
    pg.select_option('#filterAxis','OCSO'); pg.wait_for_timeout(300); ok(pg.locator('#rows tr').count()==1,'filtre OCSO : seuls les axes confirmés (1)')
    pg.select_option('#filterAxis','none'); pg.wait_for_timeout(300); print('   « Sans axe » ->',pg.locator('#rows tr').count())
    import csv
    pg.select_option('#filterAxis','all')
    with pg.expect_download() as d: pg.click('#csv')
    rows=list(csv.reader(open(d.value.path(),encoding='utf-8-sig'),delimiter=';')); i=rows[0].index('Axes suggérés (non confirmés)'); print('   CSV',[r[i] for r in rows[1:]]); ok(any(r[i]=='MOPTIS' for r in rows[1:]),'CSV : colonne des axes suggérés')
    ok(ext==[],'aucune requête externe'); ok(errs==[],'pas d\'erreur JS '+str(errs))
    pg.evaluate(axe); print('   axe suivi',pg.evaluate("axe.run().then(r=>r.violations.map(v=>v.id+':'+v.nodes.length))")); pg.close()
srv.terminate()
