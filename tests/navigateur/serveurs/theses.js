const ROOT=require('path').join(__dirname,'../../..');
const R=(ROOT+'/'),D=require(R+'tests/donnees/theses.json');
const seed=JSON.parse(require('fs').readFileSync(R+'netlify/functions/lib/chercheurs-seed.json'));const L=Array.isArray(seed)?seed:Object.values(seed).find(Array.isArray);
const P=require.resolve(R+'netlify/functions/lib/chercheurs.js');require.cache[P]={id:P,filename:P,loaded:true,exports:{publicList:async()=>({list:L})}};
const pp=L.map(c=>(c.idref||'').split('/').pop()).filter(Boolean);
const more=Array.from({length:96},(_,i)=>({...D.theses[i%3],id:i%3?String(2000+i%26)+'VERS'+String(1000+i):'s'+(5000+i),dateSoutenance:i%3?'01/01/'+(2000+i%26):null,datePremiereInscriptionDoctorat:i%3?null:'01/10/'+(2018+i%8),directeurs:[{ppn:pp[i%pp.length],nom:'Nom'+i,prenom:'Prénom'}]}));
global.fetch=async()=>({ok:true,json:async()=>({totalHits:101,theses:D.theses.concat(more)})});
const T=require(R+'assets/theses-core.js');
require('http').createServer(async(q,s)=>{const d=await T.collect(L,[1000]);s.writeHead(200,{'content-type':'application/json'});s.end(JSON.stringify({at:d.at,stale:false,theses:d.theses,known:d.ppns.length,total:L.length,complete:d.complete}))}).listen(8891);
