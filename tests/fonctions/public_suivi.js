const ROOT=require('path').join(__dirname,'../..');
process.env.ZOTERO_API_KEY='k';process.env.ZOTERO_LIBRARY_TYPE='groups';process.env.ZOTERO_LIBRARY_ID='1';
const TYPES=['book','bookSection','journalArticle','conferencePaper'];
const mk=(n)=>Array.from({length:n},(_,i)=>({key:'K'+String(i).padStart(5,'0'),data:{key:'K'+String(i).padStart(5,'0'),itemType:TYPES[i%4],title:'T'+i,extra:'',creators:[],tags:[]}}));
const ko=[]; const ck=(n,c)=>{console.log(c?'OK  ':'FAIL',n); if(!c) ko.push(n)};
function install(o){
  const lib=mk(o.n); let inflight=0,maxPar=0,calls=[],fail429=o.fail429||0;
  global.fetch=async(u)=>{
    const url=new URL(u); const q=url.searchParams; calls.push(url.search);
    inflight++; maxPar=Math.max(maxPar,inflight); await new Promise(r=>setTimeout(r,15)); inflight--;
    if(o.reject400 && q.get('itemType')) return {ok:false,status:400,headers:{get:()=>null},text:async()=>'bad'};
    if(fail429>0 && q.get('start')==='200'){fail429--; return {ok:false,status:429,headers:{get:h=>h==='Retry-After'?'0':null},text:async()=>'slow'};}
    const s=+q.get('start'),l=+q.get('limit'); const items=lib.slice(s,s+l);
    const hasMore=s+l<lib.length;
    return {ok:true,status:200,headers:{get:h=>h==='Link'?(hasMore?'<x>; rel="next"':''):(h==='Total-Results'&&!o.noTotal?String(lib.length):null)},text:async()=>JSON.stringify(items)};
  };
  return {calls:()=>calls,maxPar:()=>maxPar,lib};
}
const run=async(o,qs)=>{delete require.cache[require.resolve((ROOT+'/netlify/functions/public-suivi.js'))]; const h=require((ROOT+'/netlify/functions/public-suivi.js')); const m=install(o); const t=Date.now(); const r=await h.handler({httpMethod:'GET',headers:{},queryStringParameters:qs||{}}); return {r,m,ms:Date.now()-t,b:JSON.parse(r.body)};};
(async()=>{
 let x=await run({n:1500});
 ck('1500 notices récupérées', x.b.count===1500 && x.b.items.length===1500);
 const keys=x.b.items.map(i=>i.key); ck('ordre conservé, sans doublon', keys.every((k,i)=>k==='K'+String(i).padStart(5,'0')) && new Set(keys).size===1500);
 ck('15 pages, 4 en parallèle au plus', x.m.calls().length===15 && x.m.maxPar()===4, x.m.maxPar());
 ck('filtre de types et tri par date d’ajout demandés', x.m.calls().every(c=>c.includes('itemType=')&&c.includes('sort=dateAdded')));
 ck('cache CDN 30 s sur succès', x.r.headers['Netlify-CDN-Cache-Control']==='public, s-maxage=30');
 x=await run({n:300,reject400:true}); ck('filtre refusé (400) : relance sans filtre', x.b.count===300);
 x=await run({n:500,fail429:2}); ck('429 : nouvelle tentative, résultat complet', x.b.count===500, x.r.statusCode+' '+x.b.count);
 x=await run({n:450,noTotal:true}); ck('Total-Results absent : lecture séquentielle complète', x.b.count===450 && x.m.maxPar()===1);
 x=await run({n:50}); ck('petite bibliothèque : une seule requête', x.m.calls().length===1 && x.b.count===50);
 x=await run({n:40},{fields:'collab'}); ck('mode allégé : champs réduits', Object.keys(x.b.items[0]).sort().join()==='creators,date,itemType,key,title', JSON.stringify(x.b.items[0]));
 x=await run({n:0}); ck('bibliothèque vide', x.b.count===0);
 x=await run({n:500},{start:'100',limit:'100'}); ck('mode page conservé', x.b.mode==='page' && x.b.count===100);
 global.fetch=async()=>({ok:false,status:403,headers:{get:()=>null},text:async()=>'forbidden'});
 delete require.cache[require.resolve((ROOT+'/netlify/functions/public-suivi.js'))];
 const h=require((ROOT+'/netlify/functions/public-suivi.js')); const e=await h.handler({httpMethod:'GET',headers:{},queryStringParameters:{}});
 ck('erreur Zotero : 500 non mise en cache', e.statusCode===500 && e.headers['Cache-Control']==='no-store' && !e.headers['Netlify-CDN-Cache-Control']);
 console.log('ECHECS',ko);
})();
