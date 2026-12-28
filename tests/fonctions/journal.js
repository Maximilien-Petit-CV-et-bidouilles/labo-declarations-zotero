const ROOT=require('path').join(__dirname,'../..');
process.env.ZOTERO_API_KEY='k';process.env.ZOTERO_LIBRARY_TYPE='users';process.env.ZOTERO_LIBRARY_ID='1';process.env.ADMIN_EMAILS='a@b.fr,alice@x.fr,bob@x.fr';
const R=(ROOT+'/');
let fails=[];const ok=(c,m)=>{console.log(c?'OK  ':'FAIL',m);if(!c)fails.push(m)};
let stores={}, failWrite=false, failStore=false;
require.cache[require.resolve(R+'node_modules/@netlify/blobs')]={id:'x',filename:'x',loaded:true,exports:{connectLambda:()=>{},
 getStore:(o)=>{ if(failStore) throw new Error('no env'); if(o.consistency==='strong') throw new Error('BlobsConsistencyError simulée'); const n=o.name; stores[n]=stores[n]||{}; const S=stores[n];
  return {get:async(k)=>S[k]?JSON.parse(S[k]):null,setJSON:async(k,v)=>{ if(failWrite&&n==='journal') throw new Error('write fail'); S[k]=JSON.stringify(v)},delete:async(k)=>{delete S[k]},list:async({prefix})=>({blobs:Object.keys(S).filter(k=>k.startsWith(prefix)).map(key=>({key}))})};}}};
const US=require(R+'netlify/functions/admin-update-status.js').handler, IG=require(R+'netlify/functions/admin-hal-ignored.js').handler, BK=require(R+'netlify/functions/admin-backup.js').handler, JR=require(R+'netlify/functions/admin-journal.js').handler;
global.fetch=async(u,o)=>{
 if(/identity\/user/.test(u)) return {ok:true,status:200,json:async()=>({email:'a@b.fr'})};
 if(/items\/ABCD1234$/.test(u)){ if(o&&o.method==='PUT') return {ok:true,status:200,text:async()=>''}; return {ok:true,status:200,text:async()=>JSON.stringify({data:{key:'ABCD1234',version:5,title:'Mon article\nsur deux lignes',extra:'[DLAB]\nhal_create: yes\nhal_done: no\n[/DLAB]'}})}; }
 if(/api.zotero.org.*\/items\?/.test(u)) return {ok:true,status:200,headers:{get:()=>null},text:async()=>JSON.stringify([{key:'A'},{key:'B'}])};
 throw new Error('url '+u);};
const ctx=(e)=>({clientContext:{user:{email:e||'a@b.fr'}}});
const ev=(o)=>Object.assign({httpMethod:'GET',headers:{authorization:'Bearer x'},queryStringParameters:{}},o);
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 let r=await US(ev({httpMethod:'POST',body:JSON.stringify({key:'ABCD1234',patch:{hal_done:'yes'}})}),ctx('alice@x.fr')); ok(r.statusCode===200,'statut modifié');
 await sleep(3);
 r=await IG(ev({httpMethod:'POST',body:JSON.stringify({halId:'hal-0123456',action:'ignore',reason:'homonyme',label:'Un titre'})}),ctx('bob@x.fr')); ok(r.statusCode===200,'écarter');
 await sleep(3);
 r=await IG(ev({httpMethod:'POST',body:JSON.stringify({halId:'hal-0123456',action:'restore'})}),ctx('bob@x.fr')); await sleep(3);
 r=await BK(ev({}),ctx('alice@x.fr')); ok(r.statusCode===200,'sauvegarde');
 const keys=Object.keys(stores.journal); ok(keys.length===4 && keys.every(k=>/^ev\/\d{13}-[0-9a-f]{4}$/.test(k)),'4 enregistrements, clés conformes');
 r=await JR({httpMethod:'GET',headers:{},queryStringParameters:{}},{}); ok(r.statusCode===401,'journal sans connexion → 401');
 r=await JR(ev({}),ctx()); let b=JSON.parse(r.body); ok(r.statusCode===200&&b.events.length===4&&b.next===null,'journal lu');
 ok(b.events.map(e=>e.action).join()==='backup,restore,ignore,status','plus récents d abord: '+b.events.map(e=>e.action));
 const st=b.events[3]; ok(st.by==='alice@x.fr'&&st.target==='ABCD1234'&&st.label==='Mon article sur deux lignes'&&/hal_done : no → yes/.test(st.detail)&&/^\d{4}-\d\d-\d\dT/.test(st.at),'statut: auteur, cible, titre sans saut de ligne, détail '+st.detail);
 ok(b.events[2].by==='bob@x.fr'&&b.events[2].label==='Un titre'&&b.events[2].detail==='homonyme'&&b.events[2].target==='hal-0123456','écartement');
 ok(b.events[0].detail==='2 notices'&&/sauvegarde-zotero-/.test(b.events[0].target),'sauvegarde détail');
 // filtres
 r=await JR(ev({queryStringParameters:{action:'ignore'}}),ctx()); ok(JSON.parse(r.body).events.length===1,'filtre action');
 r=await JR(ev({queryStringParameters:{who:'ALICE'}}),ctx()); ok(JSON.parse(r.body).events.length===2,'filtre personne (casse ignorée)');
 const day=new Date().toISOString().slice(0,10);
 r=await JR(ev({queryStringParameters:{from:day,to:day}}),ctx()); ok(JSON.parse(r.body).events.length===4,'filtre dates');
 r=await JR(ev({queryStringParameters:{from:'2999-01-01'}}),ctx()); ok(JSON.parse(r.body).events.length===0,'dates futures: vide');
 // pagination
 r=await JR(ev({queryStringParameters:{limit:'3'}}),ctx()); b=JSON.parse(r.body); ok(b.events.length===3&&b.next,'page 1: 3 + suite');
 r=await JR(ev({queryStringParameters:{limit:'3',after:b.next}}),ctx()); let b2=JSON.parse(r.body); ok(b2.events.length===1&&b2.next===null&&b2.events[0].action==='status','page 2: reste 1, fin');
 r=await JR(ev({queryStringParameters:{limit:'2',action:'status'}}),ctx()); b=JSON.parse(r.body); ok(b.events.length===1&&b.next===null,'filtre + limite: pas de suite fantôme');
 // validations
 for (const q of [{after:'../x'},{action:'x'},{from:'hier'},{to:'2026-1-1'}]){ r=await JR(ev({queryStringParameters:q}),ctx()); ok(r.statusCode===400,'refus '+JSON.stringify(q)); }
 r=await JR(ev({httpMethod:'POST'}),ctx()); ok(r.statusCode===405,'POST refusé');
 process.env.ADMIN_EMAILS='autre@x.fr'; r=await JR(ev({}),ctx()); ok(r.statusCode===403,'liste blanche'); process.env.ADMIN_EMAILS='a@b.fr,alice@x.fr,bob@x.fr';
 // résilience : le journal en panne ne bloque pas l'action
 failWrite=true; r=await US(ev({httpMethod:'POST',body:JSON.stringify({key:'ABCD1234',patch:{hal_done:'yes'}})}),ctx()); ok(r.statusCode===200,'écriture du journal en panne: action réussie quand même');
 r=await BK(ev({}),ctx()); ok(r.statusCode===200,'sauvegarde idem'); failWrite=false;
 failStore=true; r=await JR(ev({}),ctx()); ok(r.statusCode===503&&/n'est pas disponible/.test(r.body),'stockage absent → 503 FR'); failStore=false;
 // 250 événements: pagination complète sans doublon
 const S=stores.journal; for(let i=0;i<250;i++){ const k='ev/'+String(9999999999999-(Date.now()+10+i)).padStart(13,'0')+'-'+i.toString(16).padStart(4,'0'); S[k]=JSON.stringify({at:new Date().toISOString(),by:'z@x.fr',action:'status',target:'T'+i,label:'',detail:''}); }
 let after='',seen=new Set(),pages=0; do{ r=await JR(ev({queryStringParameters:{limit:'100',after}}),ctx()); b=JSON.parse(r.body); b.events.forEach(e=>seen.add(e.key)); after=b.next||''; pages++; }while(after&&pages<10);
 ok(seen.size===Object.keys(S).length&&pages===3,'254 événements en 3 pages sans doublon: '+seen.size+'/'+Object.keys(S).length);
 console.log(fails.length?'ECHECS '+fails:'TOUT OK');
})();
