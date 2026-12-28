const ROOT=require('path').join(__dirname,'../..');
process.env.ADMIN_EMAILS='a@b.fr,max@labo.fr';process.env.HAL_COLLECTION='LAREQUOI';
let fails=[];const ok=(c,m)=>{console.log(c?'OK  ':'FAIL',m);if(!c)fails.push(m)};
const R=(ROOT+'/');
const A=require(R+'netlify/functions/admin-hal-author.js').handler;
// mock blobs
let blob={}, connected=0, failStore=false;
require.cache[require.resolve(R+'node_modules/@netlify/blobs')]={id:'x',filename:'x',loaded:true,exports:{
  connectLambda:()=>{connected++},
  getStore:(o)=>{ if(o.consistency==='strong') throw new Error('strong simulée'); if(failStore) throw new Error('no env'); return {get:async(k)=>blob[k]?JSON.parse(blob[k]):null,setJSON:async(k,v)=>{blob[k]=JSON.stringify(v)},delete:async(k)=>{delete blob[k]},list:async({prefix})=>({blobs:Object.keys(blob).filter(k=>k.startsWith(prefix)).map(key=>({key}))})}}}};
const I=require(R+'netlify/functions/admin-hal-ignored.js').handler;
let urls=[];
global.fetch=async(u,o)=>{urls.push(String(u));
 if(/identity\/user/.test(u)) return {ok:true,status:200,json:async()=>({email:'a@b.fr'})};
 if(/archives-ouvertes/.test(u)) return {ok:true,status:200,json:async()=>({response:{numFound:2,docs:[
  {halId_s:'hal-01234567',uri_s:'https://hal.science/hal-01234567',doiId_s:['10.1/ABC'],title_s:['Titre un'],producedDateY_i:2024,docType_s:'ART',authFullName_s:['A B','C D'],journalTitle_s:'Revue X',collCode_s:['LAREQUOI','X']},
  {halId_s:'hal-0000002',title_s:['Titre deux'],producedDateY_i:2023,docType_s:'COMM',conferenceTitle_s:'Conf'},{halId_s:'',title_s:['sans id']}]}})};
 throw new Error('url inattendue '+u);};
const ev=(o)=>Object.assign({httpMethod:'GET',headers:{authorization:'Bearer x'},queryStringParameters:{}},o);
const ctx={clientContext:{user:{email:'a@b.fr'}}};
(async()=>{
 let r=await A({httpMethod:'GET',headers:{},queryStringParameters:{}},{}); ok(r.statusCode===401,'author sans connexion → 401');
 r=await A(ev({queryStringParameters:{field:'authIdPerson_i',value:'1376936',from:'2022'}}),ctx); ok(r.statusCode===200,'author 200');
 let b=JSON.parse(r.body); ok(b.docs.length===2 && b.docs[0].doi==='10.1/abc' && b.docs[0].inColl===true && b.docs[0].authors.length===2 && b.docs[1].venue==='Conf','docs allégés (sans id exclu)');
 const u=urls[urls.length-1]; ok(/q=authIdPerson_i%3A1376936/.test(u) && /producedDateY_i%3A%5B2022\+TO\+\*%5D/.test(u) && /docType_s%3A%28ART\+OR\+COMM\+OR\+COUV\+OR\+OUV%29/.test(u),'requête HAL attendue: '+u.slice(0,200));
 r=await A(ev({queryStringParameters:{field:'authIdHal_s',value:'annie-bartoli'}}),ctx); ok(/q=authIdHal_s%3A%22annie-bartoli%22/.test(urls[urls.length-1]),'idHAL entre guillemets');
 for (const q of [{field:'authIdPerson_i',value:'12 OR 1'},{field:'authIdPerson_i',value:'1)&fq=x'},{field:'q',value:'1'},{field:'authIdHal_s',value:'a" OR "b'},{field:'authIdFormPerson_s',value:'12'},{}]){ const n=urls.length; r=await A(ev({queryStringParameters:q}),ctx); ok(r.statusCode===400 && urls.length===n,'refus '+JSON.stringify(q)); }
 r=await A(ev({queryStringParameters:{field:'authIdPerson_i',value:'1',from:'abc'}}),ctx); ok(/producedDateY_i%3A%5B20\d\d\+TO/.test(urls[urls.length-1]),'from invalide → défaut');
 r=await A(ev({httpMethod:'POST'}),ctx); ok(r.statusCode===405,'POST refusé');
 const g=global.fetch; global.fetch=async()=>({ok:false,status:500}); r=await A(ev({queryStringParameters:{field:'authIdPerson_i',value:'1'}}),ctx); ok(r.statusCode===502 && /HAL ne répond pas/.test(r.body),'HAL en panne → 502 FR'); global.fetch=g;
 process.env.ADMIN_EMAILS='autre@x.fr'; r=await A(ev({queryStringParameters:{field:'authIdPerson_i',value:'1'}}),ctx); ok(r.statusCode===403,'liste blanche → 403'); process.env.ADMIN_EMAILS='a@b.fr,max@labo.fr';
 // ignorés
 r=await I({httpMethod:'GET',headers:{}},{}); ok(r.statusCode===401,'ignored sans connexion → 401');
 r=await I(ev({}),ctx); ok(r.statusCode===200 && JSON.stringify(JSON.parse(r.body).ignored)==='{}','liste vide');
 r=await I(ev({httpMethod:'POST',body:JSON.stringify({halId:'hal-01234567v2',action:'ignore',reason:'homonyme'})}),ctx); ok(r.statusCode===200,'écarter');
 r=await I(ev({}),ctx); let ig=JSON.parse(r.body).ignored; ok(ig['hal-01234567']&&ig['hal-01234567'].by==='a@b.fr'&&ig['hal-01234567'].reason==='homonyme'&&/^\d{4}-\d\d-\d\d$/.test(ig['hal-01234567'].at),'enregistré (v2 retirée, auteur, date)');
 r=await I(ev({httpMethod:'POST',body:JSON.stringify({halId:'hal-0000002',action:'ignore'})}),ctx); r=await I(ev({}),ctx); ok(Object.keys(JSON.parse(r.body).ignored).length===2,'deux écartées');
 r=await I(ev({httpMethod:'POST',body:JSON.stringify({halId:'hal-01234567',action:'restore'})}),ctx); r=await I(ev({}),ctx); ig=JSON.parse(r.body).ignored; ok(Object.keys(ig).length===1&&ig['hal-0000002'],'rétablir');
 for (const b of [{halId:'../x',action:'ignore'},{halId:'hal-01234567',action:'drop'},{halId:'',action:'ignore'}]){ r=await I(ev({httpMethod:'POST',body:JSON.stringify(b)}),ctx); ok(r.statusCode===400,'refus '+JSON.stringify(b)); }
 r=await I(ev({httpMethod:'POST',body:'{pas du json'}),ctx); ok(r.statusCode===400,'JSON illisible → 400');
 r=await I(ev({httpMethod:'DELETE'}),ctx); ok(r.statusCode===405,'DELETE refusé');
 failStore=true; r=await I(ev({}),ctx); ok(r.statusCode===503&&/n'est pas disponible/.test(r.body),'stockage absent → 503 FR'); failStore=false;
 process.env.ADMIN_EMAILS='autre@x.fr'; r=await I(ev({}),ctx); ok(r.statusCode===403,'ignored liste blanche → 403');
 console.log(fails.length?'ECHECS '+fails:'TOUT OK');
})();
