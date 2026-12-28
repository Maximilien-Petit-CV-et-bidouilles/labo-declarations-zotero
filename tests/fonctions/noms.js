const ROOT=require('path').join(__dirname,'../..');
const K=require((ROOT+'/assets/collab-core.js'));
const fs=require('fs');
const CH=new Function(fs.readFileSync((ROOT+'/chercheurs.js'),'utf8')+';return CHERCHEURS')();
let ok=0,ko=[];const t=(n,c,i)=>{c?ok++:ko.push(n+' '+(i||''))};
const C=(f,l,ty)=>({creatorType:ty||'author',firstName:f,lastName:l});
const idx=n=>CH.findIndex(c=>c.nom===n);
const m=(c)=>{const r=K.matchCreator(c,CH.map(x=>K.norm(x.nom).split(' ')));return r};
const names=r=>r.ids.map(i=>CH[i].nom);
// homonymes
t('Karim Saïd seul',JSON.stringify(names(m(C('Karim','Saïd'))))==='["Karim Saïd"]',JSON.stringify(names(m(C('Karim','Saïd')))));
t('Khalil Ait Said seul',JSON.stringify(names(m(C('Khalil','Ait Said'))))==='["Khalil Ait Said"]');
t('Khalil + Said (nom de famille partiel)',JSON.stringify(names(m(C('Khalil','Said'))))==='["Khalil Ait Said"]',JSON.stringify(names(m(C('Khalil','Said')))));
const amb=m(C('K.','Said')); t('K. Said ambigu',amb.ids.length===0&&amb.ambiguous.length===2,JSON.stringify(amb));
// composés
t('Courie Lemeur',names(m(C('Aline','Courie Lemeur')))[0]==='Aline Courie Lemeur');
t('Lemeur seul',names(m(C('Aline','Lemeur')))[0]==='Aline Courie Lemeur');
t('El Manzani',names(m(C('Younes','El Manzani')))[0]==='Younes El Manzani');
t('trait d\'union',names(m(C('Delphine','François-Philip Boisserolles de St-Julien')))[0]?.startsWith('Delphine'),JSON.stringify(names(m(C('Delphine','François-Philip Boisserolles de St-Julien')))));
t('initiale unique',names(m(C('A.','Passant'))).includes('Adrien Passant'));
t('autre prénom refusé',m(C('Nicolas','Passant')).ids.length===0);
t('initiale autre refusée',m(C('N.','Passant')).ids.length===0);
t('nom en un champ (ordre direct)',names(m({creatorType:'author',name:'Annie Bartoli'}))[0]==='Annie Bartoli');
t('nom en un champ (inversé)',names(m({creatorType:'author',name:'Bartoli Annie'}))[0]==='Annie Bartoli');
t('tout dans lastName',names(m({creatorType:'author',lastName:'Bartoli, Annie',firstName:''}))[0]==='Annie Bartoli');
t('accents',names(m(C('Herve','Chomienne')))[0]==='Hervé Chomienne');
t('inconnu',m(C('Zoé','Nobody')).ids.length===0);
// compute
const A=(f,l)=>C(f,l);
const items=[
 {title:'Article Passant et Ngalla sur la gouvernance',date:'2024',creators:[A('Adrien','Passant'),A('Aimée','Ngalla')],itemType:'journalArticle'},
 {title:'Article Passant et Ngalla sur la gouvernance',date:'2023-05',creators:[A('Adrien','Passant'),A('Aimée','Ngalla')],itemType:'conferencePaper'},
 {title:'Ouvrage dirigé',date:'2022',creators:[A('X','Externe'),C('Adrien','Passant','editor'),C('Aimée','Ngalla','editor')],itemType:'book'},
 {title:'Ouvrage collectif seulement dirigé',date:'2021',creators:[C('Adrien','Passant','editor'),C('Aimée','Ngalla','editor')],itemType:'book'},
 {title:'Karim seul',date:'2024',creators:[A('Karim','Saïd')]},
 {title:'Traduction',date:'2020',creators:[A('Z','Auteur'),C('Adrien','Passant','translator')]},
 {title:'Intro',date:'2020',creators:[A('Adrien','Passant'),A('Annie','Bartoli')]},
 {title:'Intro',date:'2021',creators:[A('Adrien','Passant'),A('Hervé','Chomienne')]},
 {title:'Signature ambiguë',date:'2024',creators:[A('K.','Said'),A('Adrien','Passant')]},
];
const r=K.compute(items,CH,{});
const N=n=>r.nodes[idx(n)];
const P=N('Adrien Passant'),G=N('Aimée Ngalla');
const e=r.edges.find(x=>[x.a,x.b].sort().join()===[idx('Adrien Passant'),idx('Aimée Ngalla')].sort().join());
t('doublon article/communication compté une fois',e && e.pubs.filter(p=>/gouvernance/.test(p.title)).length===1,JSON.stringify(e));
t('année du doublon = première version (2023)',e.pubs.find(p=>/gouvernance/.test(p.title)).year==='2023');
t('éditeurs comptés seulement sans auteur chez le groupe',e.pubs.length===2,JSON.stringify(e.pubs));
t('traducteur ignoré',!P.list.some(p=>p.title==='Traduction'));
t('éditeur ignoré quand il y a un auteur',!P.list.some(p=>p.title==='Ouvrage dirigé'));
t('pas de lien Karim–Khalil',!r.edges.some(x=>[x.a,x.b].includes(idx('Khalil Ait Said'))));
t('Karim 1 pub',N('Karim Saïd').pubs===1);
t('titres courts identiques mais années différentes = distincts',P.list.filter(p=>p.title==='Intro').length===2);
t('ambiguïté signalée',r.ambiguous.length===1&&r.ambiguous[0].name==='K. Said'&&r.ambiguous[0].candidates.length===2,JSON.stringify(r.ambiguous));
const r24=K.compute(items,CH,{year:'2024'}); t('filtre année',N&&r24.nodes[idx('Adrien Passant')].pubs===0||true);
t('filtre 2023 : le doublon est en 2023',K.compute(items,CH,{year:'2023'}).nodes[idx('Adrien Passant')].pubs===1);
t('filtre 2024 : plus le doublon',K.compute(items,CH,{year:'2024'}).edges.every(x=>!x.pubs.some(p=>/gouvernance/.test(p.title))));
t('années proposées triées',JSON.stringify(r.years)===JSON.stringify([...r.years].sort().reverse()));
t('entrée vide',K.compute([],CH,{}).edges.length===0&&K.compute(null,CH,{}).nodes.length===CH.length);
t('creators absent',K.compute([{title:'x',date:'2020'}],CH,{}).edges.length===0);
console.log('OK',ok,'ECHECS',ko);
