const ROOT=require('path').join(__dirname,'../..');
global.window={}; const fs=require('fs');
const store={}; global.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=v}};
eval(fs.readFileSync((ROOT+'/hal-status.js'),'utf8'));
const H=window.HalStatus; let ko=[]; const ck=(n,c)=>{console.log(c?'OK  ':'FAIL',n); if(!c) ko.push(n)};
const A=(l)=>({creatorType:'author',firstName:'X',lastName:l});
const doc=(o)=>Object.assign({title:'',year:2024,type:'ART',authors:[],inColl:true},o);
const it=(o)=>Object.assign({itemType:'journalArticle',title:'',date:'2024',creators:[]},o);
ck('titre identique, type, auteur, année → sure', H.judge(it({title:'Gouvernance et performance des organisations publiques',creators:[A('Passant')]}),doc({title:'Gouvernance et performance des organisations publiques',authors:['Passant','Martin']}))==='sure');
ck('titre générique « Introduction » → pas sure', H.judge(it({title:'Introduction',creators:[A('Passant')]}),doc({title:'Introduction',authors:['Passant']}))==='prob');
ck('titre générique, autre auteur → rien', H.judge(it({title:'Introduction',creators:[A('Passant')]}),doc({title:'Introduction',authors:['Durand']}))!=='sure');
ck('article Zotero vs communication HAL (même titre) → prob, pas sure', H.judge(it({title:'Gouvernance et performance des organisations publiques',creators:[A('Passant')]}),doc({type:'COMM',title:'Gouvernance et performance des organisations publiques',authors:['Passant']}))==='prob');
ck('communication Zotero vs COMM HAL → sure', H.judge(it({itemType:'conferencePaper',title:'Gouvernance et performance des organisations publiques',creators:[A('Passant')]}),doc({type:'COMM',title:'Gouvernance et performance des organisations publiques',authors:['Passant']}))==='sure');
ck('auteurs différents, titre identique → prob (jamais sure)', H.judge(it({title:'Gouvernance et performance des organisations publiques',creators:[A('Passant')]}),doc({title:'Gouvernance et performance des organisations publiques',authors:['Durand']}))==='prob');
ck('auteurs différents, titre seulement proche → rien', H.judge(it({title:'Gouvernance et performance des organisations publiques locales',creators:[A('Passant')]}),doc({title:'Gouvernance et performance des organisations publiques',authors:['Durand']}))===null);
ck('année éloignée → prob', H.judge(it({date:'2015',title:'Gouvernance et performance des organisations publiques',creators:[A('Passant')]}),doc({title:'Gouvernance et performance des organisations publiques',authors:['Passant']}))==='prob');
ck('HAL sans auteurs connus : titre long identique → sure', H.judge(it({title:'Gouvernance et performance des organisations publiques',creators:[A('Passant')]}),doc({title:'Gouvernance et performance des organisations publiques',authors:[]}))==='sure');
ck('compat. formulaires (objets simples sans type ni auteurs)', H.judge({title:'Gouvernance et performance des organisations publiques',date:'2024'},{title:'Gouvernance et performance des organisations publiques',year:2024})==='sure');
ck('titre différent → null', H.judge(it({title:'Autre sujet complètement différent ici'}),doc({title:'Gouvernance et performance'}))===null);

(async()=>{
 // panne de la collection : callback appelé avec « err »
 let calls=0, last;
 global.fetch=async()=>({ok:false,status:502,json:async()=>({})});
 const items=[{key:'a',title:'x y z'},{key:'b',title:'u v w'}];
 const r=await H.run(items,res=>{calls++;last=res});
 ck('HAL en panne : onDone appelé et statut err', calls===1 && last.get('a').s==='err' && r.get('b').s==='err');
 // cache + parallélisme
 const coll=[doc({id:'hal-1',title:'Gouvernance et performance des organisations publiques',authors:['Passant']})];
 let posts=0, maxPar=0, par=0;
 global.fetch=async(u,o)=>{ if(o&&o.method==='POST'){ posts++; par++; maxPar=Math.max(maxPar,par); await new Promise(r=>setTimeout(r,20)); par--; const d=JSON.parse(o.body); const m={}; d.items.forEach(i=>{ if(i.k==='k5') m[i.k]={via:'doi',uri:'u',inColl:false}; }); return {ok:true,json:async()=>({matches:m})}; } return {ok:true,json:async()=>({docs:coll})}; };
 const many=Array.from({length:130},(_,i)=>({key:'k'+i,title:'Titre unique numero '+i+' alpha beta',date:'2024',doi:i===5?'10.1/x':''}));
 many.push({key:'in',itemType:'journalArticle',title:'Gouvernance et performance des organisations publiques',date:'2024',creators:[A('Passant')]});
 let prog=[]; const r2=await H.run(many,()=>{}, {cache:true, progress:p=>prog.push(p.done)});
 ck('130 notices hors collection : 4 paquets, parallèle ≤ 3', posts===4 && maxPar>=2 && maxPar<=3);
 ck('statuts : todo / hal / coll', r2.get('k0').s==='todo' && r2.get('k5').s==='hal' && r2.get('in').s==='coll');
 ck('progression signalée jusqu’au total', prog[prog.length-1]===130);
 const before=posts; await H.run(many,()=>{}, {cache:true});
 ck('2e passage : tout vient du cache (0 requête)', posts===before);
 await H.run(many,()=>{}, {cache:true, fresh:true});
 ck('Rafraîchir : ignore le cache', posts===before+4);
 // paquet en échec → err, non mis en cache
 global.fetch=async(u,o)=>{ if(o&&o.method==='POST') return {ok:false,status:500,json:async()=>({})}; return {ok:true,json:async()=>({docs:[]})}; };
 const r3=await H.run([{key:'z',title:'Zzz yyy xxx www'}],()=>{}, {cache:true, fresh:true});
 ck('paquet en échec → err', r3.get('z').s==='err');
 console.log('ECHECS',ko);
})();
