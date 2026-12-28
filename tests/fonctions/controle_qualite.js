const ROOT=require('path').join(__dirname,'../..');
const QC=require((ROOT+'/controle-qualite.js'));
let ok=0,ko=[];const t=(n,c,i)=>{c?ok++:ko.push(n+(i?' '+i:''))};
const A=(f,l,ty)=>({creatorType:ty||'author',firstName:f,lastName:l});
const base=(o)=>Object.assign({itemType:'journalArticle',title:'Titre complet de test',date:'2024-03-01',creators:[A('Adrien','Passant')],publicationTitle:'Revue',language:'fr',doi:'10.1234/abc',issn:'1234-5678',tex:{}},o);
const codes=(it,all)=>QC.check([it],all).flatMap(r=>r.codes.map(c=>c.code));
// langues
for(const l of ['fr','FR','Fr','fr-FR','en_US','fre','fra','eng','ger','Français','French','français','anglais','fr, en','fr;en','français et anglais','FRE']) t('langue « '+l+' » acceptée',!codes(base({language:l})).includes('language'),JSON.stringify(codes(base({language:l}))));
for(const l of ['','xx1','klingon']) t('langue « '+l+' » refusée',codes(base({language:l})).includes('language'));
// dates
const D=QC.isoDay;
const cases={'2024-05-12':'2024-05-12','2024-05-12T10:00:00':'2024-05-12','2024/05/12':'2024-05-12','12/05/2024':'','25/05/2024':'2024-05-25','05/25/2024':'2024-05-25','12.12.2024':'2024-12-12','May 12, 2024':'2024-05-12','12 mai 2024':'2024-05-12','1er juin 2023':'2023-06-01','3 juillet 2022':'2022-07-03','12 Sept. 2021':'2021-09-12','Aug 3rd, 2020':'2020-08-03','14 décembre 2019':'2019-12-14','février 2024':'','2024':'','2024-02-30':'','31/04/2024':'','':'','n’importe quoi':''};
for(const [k,v] of Object.entries(cases)) t('date « '+k+' » → '+(v||'∅'),D(k)===v,D(k));
const conf=(o)=>base(Object.assign({itemType:'conferencePaper',publicationTitle:'',conferenceName:'Conf',place:'Paris, France',tex:{'x-audience':'international','x-peerreviewing':'yes','x-invitedcommunication':'no','x-proceedings':'yes'}},o));
t('conf date texte reconnue',!codes(conf({date:'May 12, 2024'})).includes('confdate'));
t('conf date FR reconnue',!codes(conf({date:'25/05/2024'})).includes('confdate'));
t('conf date ambiguë signalée avec valeur',(()=>{const r=QC.check([conf({date:'12/05/2024'})])[0];const c=r&&r.codes.find(c=>c.code==='confdate');return c&&/12\/05\/2024/.test(c.detail)})());
t('conf année seule signalée',codes(conf({date:'2024'})).includes('confdate'));
t('conf start tex ok',!codes(conf({date:'2024',tex:{'x-conferencestartdate':'2024-05-12','x-audience':'international','x-peerreviewing':'yes','x-invitedcommunication':'no','x-proceedings':'yes'}})).includes('confdate'));
// auteurs
const ed=[A('Ed','Itor','editor')];
t('chapitre éditeurs seuls → aucun auteur',codes(base({itemType:'bookSection',publicationTitle:'',bookTitle:'L',creators:ed})).includes('authors'));
t('article éditeurs seuls → aucun auteur',codes(base({creators:ed})).includes('authors'));
t('communication éditeurs seuls → aucun auteur',codes(conf({creators:ed})).includes('authors'));
t('livre dirigé (éditeurs seuls) accepté',!codes(base({itemType:'book',publicationTitle:'',creators:ed})).includes('authors'));
t('livre sans créateur → aucun auteur',codes(base({itemType:'book',publicationTitle:'',creators:[]})).includes('authors'));
t('chapitre avec auteur + éditeur accepté',!codes(base({itemType:'bookSection',publicationTitle:'',bookTitle:'L',creators:[A('A','B'),...ed]})).includes('authors'));
t('traducteur seul → aucun auteur',codes(base({creators:[A('T','R','translator')]})).includes('authors'));
// doublons sur toute la bibliothèque
const d1=base({title:'Même titre de test long',date:'2023',zoteroUrl:'https://www.zotero.org/groups/1/items/AAA'}), d2=base({title:'Même titre de test long',date:'2023',itemType:'conferencePaper',zoteroUrl:'https://www.zotero.org/groups/1/items/BBB'});
t('doublon hors sélection détecté',QC.check([d1],[d1,d2])[0].codes.some(c=>c.code==='dup'));
const dup=QC.check([d1],[d1,d2])[0].codes.find(c=>c.code==='dup');
t('doublon : lien de l\'autre notice + année et type',dup.links.length===1&&dup.links[0].url.endsWith('BBB')&&/2023, communication/.test(dup.detail),JSON.stringify(dup));
t('sans « all » : comportement précédent',!QC.check([d1]).some(r=>r.codes.some(c=>c.code==='dup')));
t('doublon par DOI hors sélection',(()=>{const a=base({title:'A1',doi:'10.5555/xyz'}),b=base({title:'B2 très différent',date:'2020',doi:'https://doi.org/10.5555/XYZ'});return QC.check([a],[a,b])[0].codes.some(c=>c.code==='dup')})());
{const p=base();t('notice propre inchangée',QC.check([p],[p]).length===0)}
console.log('OK',ok,'ECHECS',ko);
