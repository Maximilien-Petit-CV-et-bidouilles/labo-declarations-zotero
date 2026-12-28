const ROOT=require('path').join(__dirname,'../../..');
const R=(ROOT+'/'),D=require(R+'tests/donnees/mirabel.json'),low=s=>s.toLowerCase();
D.acces.push({contenu:'Intégral',titreid:353,issn:['0338-4551'],datedebut:'2003',datefin:'2023',diffusion:'libre',embargoinfo:'P2Y',ressource:'Cairn.info',url:'https://x.fr'},{contenu:'Intégral',titreid:353,issn:['0338-4551'],datedebut:'2024',datefin:null,diffusion:'restreint',ressource:'Cairn.info',url:'https://x.fr'},{contenu:'Intégral',titreid:1332,issn:['1287-1141'],datedebut:'2012',datefin:null,diffusion:'libre',ressource:'OpenEdition',url:'https://x.fr'});
global.fetch=async url=>{const u=new URL(url),p=u.searchParams,l=(p.get('issn')||'').split(',').filter(Boolean),r=d=>({ok:true,status:200,json:async()=>d});
if(u.pathname.endsWith('/acces/titres'))return r(D.acces.filter(a=>a.issn.some(i=>l.includes(i))));if(p.get('id'))return r([{id:30514,titre:'Management & prospective',issns:[]}]);
if(p.get('titre')){const t=p.get('titre');return r(D.titres.filter(x=>t[0]==='%'?new RegExp(low(t).split('%').join('.*')).test(low(x.titre)):low(x.titre)===low(t)));}return r(D.titres.filter(x=>x.issns.some(i=>l.includes(i.issn))));};
const h=require(R+'netlify/functions/revues-mirabel.js').handler;
require('http').createServer(async(q,s)=>{const u=new URL(q.url,'http://x');const o=await h({httpMethod:'GET',headers:{host:'x','sec-fetch-site':'same-origin'},queryStringParameters:Object.fromEntries(u.searchParams)});s.writeHead(o.statusCode,o.headers);s.end(o.body)}).listen(8852);
