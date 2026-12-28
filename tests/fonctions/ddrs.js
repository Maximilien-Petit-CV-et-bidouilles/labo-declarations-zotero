const ROOT=require('path').join(__dirname,'../..');
const D=require((ROOT+'/assets/ddrs-core.js')).build();
let f=0;const ok=(c,m)=>{console.log(c?'OK  ':'FAIL',m);if(!c)f++};
const yes=t=>D.match(t).length>0;
for(const t of ['Responsabilité sociétale des entreprises et performance','La RSE dans les PME','Développement durable et territoires','Les enjeux de la transition écologique','Climate change disclosure and firm value','Corporate social responsibility in SMEs','ESG ratings and returns','Économie circulaire : un modèle ?','Greenwashing et communication','Sustainable development goals in universities','Les pratiques environnementales des hôtels','Diversité et inclusion au travail','Finance durable et investissement socialement responsable'])
  ok(yes(t),'repéré : '+t+' → '+D.match(t).join(', '));
for(const t of ['Sustainable competitive advantage and resources','Avantage concurrentiel durable et ressources','Les biens durables de consommation','Marketing digital et fidélisation','Le rôle du leader dans la décision','Pourquoi les consommateurs achètent', 'Management of resourses','Cesse de fuir','Odds ratio and odd numbers','Isréal: contexte']) ok(!yes(t),'non repéré : '+t+' → '+D.match(t).join(', '));
ok(D.match('Sustainable development and sustainability').join()==='sustainable development,sustainability','pas de doublon ni sous-mot : '+D.match('Sustainable development and sustainability'));
ok(D.match('Développement DURABLE')[0]==='developpement durable','casse/accents');
ok(D.match('Gestion durable des forêts').includes('durable'),'« durable » seul');
ok(D.match('')!==undefined&&D.match(null).length===0,'vide/null');
ok(D.match('RSE/RSO : l\'éthique')[0]==='rse','séparateurs');
process.exit(f?1:0)
