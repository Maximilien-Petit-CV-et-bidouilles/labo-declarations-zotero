const ROOT=require('path').join(__dirname,'../..');
const path=(ROOT+'/netlify/functions/');
let ok=0,ko=[];const t=(n,c,i)=>{c?ok++:ko.push(n+(i?' '+JSON.stringify(i):''))};
const fresh=(f)=>{delete require.cache[require.resolve(path+f)];if(f.includes('admin'))delete require.cache[require.resolve(path+'lib/auth.js')];return require(path+f)};
const ev=(o)=>Object.assign({httpMethod:'POST',headers:{authorization:'Bearer tok'},body:'{}'},o);
const CTX={clientContext:{user:{email:'Max@Labo.fr',sub:'1'}}};
process.env.ADMIN_EMAILS='a@b.fr,max@labo.fr';process.env.ZOTERO_API_KEY='k';process.env.ZOTERO_LIBRARY_TYPE='groups';process.env.ZOTERO_LIBRARY_ID='99';
let calls=[];
const zot=(o)=>{o=o||{};global.fetch=async(url,init)=>{calls.push({url,init});
 if(url.includes('/.netlify/identity/user')) return o.identity?o.identity(url,init):{ok:false,status:401,json:async()=>({})};
 if((init&&init.method)==='PUT'){ if(o.putStatus) return {ok:false,status:o.putStatus,text:async()=>'ZOTERO SECRET DETAIL'}; o.saved=JSON.parse(init.body); return {ok:true,status:200,text:async()=>'{}'}}
 if(o.getStatus) return {ok:false,status:o.getStatus,text:async()=>'ZOTERO SECRET DETAIL'};
 if(/\/items\?/.test(url)) return {ok:true,status:200,headers:{get:()=>null},text:async()=>JSON.stringify([{data:{key:'ABCD1234',itemType:'journalArticle',title:'T',extra:'Declarant: x'}}])};
 return {ok:true,status:200,headers:{get:()=>null},text:async()=>JSON.stringify({data:{key:'ABCD1234',version:7,itemType:'journalArticle',title:'T',extra:o.extra!==undefined?o.extra:'Declarant: Jean Dupont\n\n[DLAB]\nhal_create: yes\ncomms_publish: yes\naxes: PICMAP, MOPTIS\ncomms_link: https://Example.org/Abc_DEF\nhal_id: HAL-04512345\nnote libre sans deux points\n[/DLAB]\n\ntex.x-language: fr\n'}})}};};
const body=(o)=>JSON.stringify(o);
(async()=>{
 // ---------- authentification ----------
 let h=fresh('admin-items.js');
 zot(); let r=await h.handler({httpMethod:'GET',headers:{}},{}); t('admin-items sans jeton → 401',r.statusCode===401&&calls.length===0,r.statusCode);
 r=await h.handler({httpMethod:'GET',headers:{authorization:'Bearer faux'}},{}); t('jeton non reconnu → 401 et aucune requête Zotero',r.statusCode===401&&!calls.some(c=>c.url.includes('zotero.org')),r.statusCode);
 // fournir un Origin hostile ne doit jamais être utilisé pour vérifier
 calls=[]; delete process.env.URL; delete process.env.DEPLOY_PRIME_URL;
 r=await h.handler({httpMethod:'GET',headers:{authorization:'Bearer faux',origin:'https://evil.example'}},{});
 t('Origin hostile ignoré (aucun appel vers evil.example)',r.statusCode===401&&!calls.some(c=>c.url.includes('evil.example')),calls.map(c=>c.url));
 // identité vérifiée par Netlify
 zot(); r=await h.handler({httpMethod:'GET',headers:{authorization:'Bearer tok'}},CTX); t('identité Netlify → 200',r.statusCode===200&&JSON.parse(r.body).count===0||r.statusCode===200,r.statusCode);
 // repli : vérification auprès du site (URL du site, pas Origin)
 process.env.URL='https://test-larequoi.netlify.app'; calls=[];
 zot({identity:async()=>({ok:true,status:200,json:async()=>({id:'u1',email:'a@b.fr'})})});
 r=await h.handler({httpMethod:'GET',headers:{authorization:'Bearer tok',origin:'https://evil.example'}},{});
 t('repli : vérifié auprès de l\'URL du site',r.statusCode===200&&calls[0].url==='https://test-larequoi.netlify.app/.netlify/identity/user',calls[0]&&calls[0].url);
 // liste d'adresses autorisées
 process.env.ADMIN_EMAILS='max@labo.fr, autre@labo.fr'; zot();
 r=await h.handler({httpMethod:'GET',headers:{authorization:'Bearer tok'}},CTX); t('adresse autorisée (casse ignorée) → 200',r.statusCode===200,r.statusCode);
 r=await h.handler({httpMethod:'GET',headers:{authorization:'Bearer tok'}},{clientContext:{user:{email:'intrus@x.fr'}}}); t('adresse non autorisée → 403',r.statusCode===403&&/autorisé/.test(r.body),r.statusCode);
 delete process.env.ADMIN_EMAILS;
 r=await h.handler({httpMethod:'GET',headers:{authorization:'Bearer tok'}},{clientContext:{user:{email:'intrus@x.fr'}}}); t('sans ADMIN_EMAILS : back-office fermé (403, message de configuration)',r.statusCode===403&&/ADMIN_EMAILS/.test(r.body),r.statusCode);
 process.env.ADMIN_EMAILS='a@b.fr,max@labo.fr';
 r=await h.handler({httpMethod:'DELETE',headers:{authorization:'Bearer tok'}},CTX); t('méthode non autorisée → 405',r.statusCode===405);
 // erreur Zotero : pas de fuite
 global.fetch=async(u)=>u.includes('identity')?{ok:false,status:401}:{ok:false,status:500,headers:{get:()=>null},text:async()=>'CLE API ZOTERO SECRETE'};
 r=await h.handler({httpMethod:'GET',headers:{authorization:'Bearer tok'}},CTX); t('erreur Zotero : message général, rien du corps Zotero',r.statusCode===502&&!/SECRETE/.test(r.body)&&/Zotero/.test(r.body),r.body);
 // ---------- mise à jour ----------
 h=fresh('admin-update-status.js'); const U=h.__test;
 zot(); r=await h.handler(ev({body:body({key:'ABCD1234',patch:{hal_done:'yes'}}),headers:{}}),{}); t('update sans jeton → 401',r.statusCode===401);
 const post=async(b,o,ctx)=>{zot(o);calls.length=0;const x=await h.handler(ev({body:typeof b==='string'?b:body(b)}),ctx||CTX);return {x,saved:o&&o.saved,body:(()=>{try{return JSON.parse(x.body)}catch(e){return {}}})()}};
 let o={}; let res=await post({key:'ABCD1234',patch:{hal_done:'yes'}},o);
 t('hal_done=yes → 200',res.x.statusCode===200,res.x.body);
 const ex=o.saved.extra;
 t('lignes inchangées : casse du lien et de l\'identifiant HAL conservées',ex.includes('comms_link: https://Example.org/Abc_DEF')&&ex.includes('hal_id: HAL-04512345')&&ex.includes('axes: PICMAP, MOPTIS'),ex);
 t('ligne libre sans deux points conservée',ex.includes('note libre sans deux points'));
 t('texte hors bloc conservé',ex.startsWith('Declarant: Jean Dupont')&&ex.includes('tex.x-language: fr'));
 t('hal_done: yes et date posée',/hal_done: yes/.test(ex)&&/hal_done_date: \d{4}-\d{2}-\d{2}/.test(ex),ex);
 t('réponse : flags à jour',res.body.flags.hal_done==='yes'&&/^\d{4}-\d{2}-\d{2}$/.test(res.body.flags.hal_done_date)&&res.body.flags.comms_publish==='yes');
 t('version transmise à Zotero',calls.find(c=>c.init&&c.init.method==='PUT').init.headers['If-Unmodified-Since-Version']==='7');
 t('un seul bloc DLAB',(ex.match(/\[DLAB\]/g)||[]).length===1&&(ex.match(/\[\/DLAB\]/g)||[]).length===1);
 // retour à « à faire »
 o={extra:ex}; res=await post({key:'ABCD1234',patch:{hal_done:'no'}},o);
 t('retour « à faire » : date retirée, reste intact',/hal_done: no/.test(o.saved.extra)&&!/hal_done_date/.test(o.saved.extra)&&o.saved.extra.includes('Abc_DEF'),o.saved&&o.saved.extra);
 // déjà fait : la date d'origine est conservée
 o={extra:'[DLAB]\nhal_create: yes\nhal_done: yes\nhal_done_date: 2025-03-04\n[/DLAB]\n'}; res=await post({key:'ABCD1234',patch:{hal_done:'yes'}},o);
 t('déjà fait : date d\'origine conservée',/hal_done_date: 2025-03-04/.test(o.saved.extra),o.saved&&o.saved.extra);
 // pas de bloc
 o={extra:'Texte libre'}; res=await post({key:'ABCD1234',patch:{comms_done:'yes'}},o);
 t('notice sans bloc : bloc créé, texte conservé',o.saved.extra.startsWith('Texte libre\n\n[DLAB]\ncomms_done: yes')&&/comms_done_date/.test(o.saved.extra),o.saved&&o.saved.extra);
 // deux champs à la fois
 o={}; res=await post({key:'ABCD1234',patch:{hal_done:'oui',comms_done:'non'}},o); t('oui/non acceptés',/hal_done: yes/.test(o.saved.extra)&&/comms_done: no/.test(o.saved.extra));
 // forme { key, hal_done } directe
 o={}; res=await post({key:'ABCD1234',hal_done:'yes'},o); t('forme directe acceptée',res.x.statusCode===200);
 // validation
 for(const k of ['','../collections/X','ABCD123','ABCD12345','AB CD123','ABCD1234/children']){ res=await post({key:k,patch:{hal_done:'yes'}}); t('clé invalide « '+k+' » → 400, aucun appel Zotero',res.x.statusCode===400&&!calls.some(c=>c.url.includes('zotero.org')),res.x.statusCode); }
 res=await post({key:'ABCD1234',patch:{}}); t('aucune modification → 400',res.x.statusCode===400);
 res=await post({key:'ABCD1234',patch:{hal_done:'peut-être'}}); t('valeur inconnue → 400',res.x.statusCode===400);
 res=await post('pas du json'); t('JSON illisible → 400',res.x.statusCode===400);
 // erreurs Zotero
 res=await post({key:'ABCD1234',patch:{hal_done:'yes'}},{putStatus:412}); t('conflit 412 → 409 clair',res.x.statusCode===409&&/modifiée ailleurs/.test(res.body.message)&&!/SECRET/.test(res.x.body),res.x.body);
 res=await post({key:'ABCD1234',patch:{hal_done:'yes'}},{getStatus:404}); t('notice absente → 404',res.x.statusCode===404&&!/SECRET/.test(res.x.body));
 res=await post({key:'ABCD1234',patch:{hal_done:'yes'}},{getStatus:429}); t('429 → message de patience',res.x.statusCode===429&&/surchargé/.test(res.body.message));
 res=await post({key:'ABCD1234',patch:{hal_done:'yes'}},{getStatus:403}); t('403 Zotero → clé API à vérifier',res.x.statusCode===502&&/clé API/.test(res.body.message)&&!/SECRET/.test(res.x.body));
 res=await post({key:'ABCD1234',patch:{hal_done:'yes'}},{getStatus:500}); t('500 Zotero → message général',res.x.statusCode===502&&!/SECRET/.test(res.x.body));
 // autorisation sur update
 process.env.ADMIN_EMAILS='autre@labo.fr'; res=await post({key:'ABCD1234',patch:{hal_done:'yes'}}); t('update : adresse non autorisée → 403 sans appel Zotero',res.x.statusCode===403&&!calls.some(c=>c.url.includes('zotero.org')));
 process.env.ADMIN_EMAILS='a@b.fr,max@labo.fr';
 res=await (async()=>{zot();const x=await h.handler({httpMethod:'GET',headers:{authorization:'Bearer tok'}},CTX);return x})(); t('update en GET → 405',res.statusCode===405);
 // upsert : unitaire
 t('upsert : clé existante remplacée une seule fois',U.upsertDLAB('[DLAB]\na: 1\nb: 2\n[/DLAB]',{a:'9'}).includes('a: 9\nb: 2'));
 t('upsert : CRLF toléré',!/\r/.test(U.upsertDLAB('[DLAB]\r\na: 1\r\n[/DLAB]\r\n',{b:'2'})));
 console.log('OK',ok,'ECHECS',ko);
})();
