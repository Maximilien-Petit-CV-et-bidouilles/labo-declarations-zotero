const ROOT=require('path').join(__dirname,'../..');
process.env.ADMIN_EMAILS='a@b.fr,max@labo.fr';
let blob={};
require.cache[require.resolve((ROOT+'/node_modules/@netlify/blobs'))]={id:'x',filename:'x',loaded:true,exports:{connectLambda:()=>{},getStore:(o)=>{ if(o.consistency==='strong') throw new Error('strong simulée'); return {get:async(k)=>blob[k]?JSON.parse(blob[k]):null,setJSON:async(k,v)=>{blob[k]=JSON.stringify(v)},delete:async(k)=>{delete blob[k]},list:async({prefix})=>({blobs:Object.keys(blob).filter(k=>k.startsWith(prefix)).map(key=>({key}))})}}}};
// ---- OpenAlex
(async()=>{
 const R=(ROOT+'/');
 const O=require(R+'netlify/functions/admin-openalex-author.js').handler;
 const ev=(o)=>Object.assign({httpMethod:'GET',headers:{authorization:'Bearer x'},queryStringParameters:{}},o);
 const ctx={clientContext:{user:{email:'a@b.fr'}}}; let urls=[]; const ok2=(c,m)=>{console.log(c?'OK2 ':'FAIL',m);if(!c)process.exitCode=1};
 global.fetch=async(u)=>{urls.push(String(u)); return {ok:true,status:200,json:async()=>({meta:{count:5},results:[
  {id:'https://openalex.org/W1',doi:'https://doi.org/10.1/ABC',title:'Un article',publication_year:2024,type:'article',authorships:[{author:{display_name:'A B'}}],primary_location:{source:{display_name:'Revue',type:'journal'}}},
  {id:'https://openalex.org/W1',doi:'https://doi.org/10.1/abc',title:'Doublon',publication_year:2024,type:'article'},
  {id:'https://openalex.org/W2',doi:null,title:'Sans doi',publication_year:2023,type:'book-chapter'},
  {id:'https://openalex.org/W3',doi:'https://doi.org/10.2/x',title:'Colloque',publication_year:2023,type:'article',primary_location:{source:{display_name:'Conf',type:'conference'}}},
  {id:'https://openalex.org/W4',doi:'https://doi.org/10.3/y',title:'Jeu de données',publication_year:2023,type:'dataset'},
  {id:'https://openalex.org/W5',doi:'',title:'',publication_year:2023,type:'article'}]})};};
 let r=await O({httpMethod:'GET',headers:{},queryStringParameters:{}},{}); ok2(r.statusCode===401,'oa sans connexion → 401');
 r=await O(ev({queryStringParameters:{orcid:'0000-0003-0015-135x',from:'2022'}}),ctx); ok2(r.statusCode===200,'oa 200 (x minuscule accepté)');
 const b=JSON.parse(r.body); ok2(b.docs.length===3 && b.truncated===false,'3 docs (doublon, dataset, sans titre exclus)');
 ok2(b.docs[0].key==='doi:10.1/abc'&&b.docs[0].type==='ART'&&b.docs[0].venue==='Revue','doi minuscule, ART');
 ok2(b.docs[1].key==='oa:W2'&&b.docs[1].type==='COUV','sans DOI → clé oa:');
 ok2(b.docs[2].type==='COMM','colloque → COMM');
 const u=decodeURIComponent(urls[0]); ok2(/author\.orcid:https:\/\/orcid\.org\/0000-0003-0015-135X,from_publication_date:2022-01-01,type:article\|book\|book-chapter\|review/.test(u)&&!/mailto=/.test(u),'requête OpenAlex: '+u.slice(0,160));
 for (const q of [{orcid:'0000-0003-0015'},{orcid:'0000-0003-0015-1354,foo'},{orcid:'x'},{}]){ const n=urls.length; r=await O(ev({queryStringParameters:q}),ctx); ok2(r.statusCode===400&&urls.length===n,'refus '+JSON.stringify(q)); }
 global.fetch=async()=>({ok:false,status:500}); r=await O(ev({queryStringParameters:{orcid:'0000-0003-0015-1354'}}),ctx); ok2(r.statusCode===502&&/OpenAlex ne répond pas/.test(r.body),'panne → 502 FR');
 r=await O(ev({httpMethod:'POST'}),ctx); ok2(r.statusCode===405,'POST refusé');
 process.env.ADMIN_EMAILS='autre@x.fr'; r=await O(ev({queryStringParameters:{orcid:'0000-0003-0015-1354'}}),ctx); ok2(r.statusCode===403,'liste blanche'); process.env.ADMIN_EMAILS='a@b.fr,max@labo.fr';
 // clés doi: / oa: dans la mémoire des écartées
 const I=require(R+'netlify/functions/admin-hal-ignored.js').handler;
 for (const [id,exp] of [['doi:10.1234/abc',200],['oa:W12',200],['doi:abc',400],['oa:12',400],['doi:10.1/a b',400]]){ r=await I(ev({httpMethod:'POST',body:JSON.stringify({halId:id,action:'ignore'})}),ctx); ok2(r.statusCode===exp,'clé '+id+' → '+r.statusCode); }
})();
