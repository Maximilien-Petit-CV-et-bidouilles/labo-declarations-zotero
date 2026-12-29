const ROOT=require('path').join(__dirname,'../..');
process.env.ZOTERO_API_KEY='k';process.env.ZOTERO_LIBRARY_TYPE='users';process.env.ZOTERO_LIBRARY_ID='1';process.env.ADMIN_EMAILS='a@b.fr';
let fails=[];const ok=(c,m)=>{console.log(c?'OK  ':'FAIL',m);if(!c)fails.push(m)};
const h=require((ROOT+'/netlify/functions/admin-backup.js')).handler;
let calls=0;
global.fetch=async(u,o)=>{
 if(/identity\/user/.test(u)) return {ok:true,status:200,json:async()=>({email:'a@b.fr'})};
 calls++; const page=calls===1?[{key:'A'},{key:'B'}]:[{key:'C'}];
 return {ok:true,status:200,headers:{get:n=>n==='Link'&&calls===1?'<x>; rel="next"':n==='Last-Modified-Version'?'42':null},text:async()=>JSON.stringify(page)};
};
(async()=>{
 let r=await h({httpMethod:'GET',headers:{}},{}); ok(r.statusCode===401,'sans connexion → 401');
 r=await h({httpMethod:'GET',headers:{authorization:'Bearer x'}},{clientContext:{user:{email:'a@b.fr'}}});
 ok(r.statusCode===200,'connecté → 200'); const b=JSON.parse(require('zlib').gunzipSync(Buffer.from(r.body,'base64'))); ok(b.count===3&&b.library.version==='42','3 notices, version');
 ok(/attachment; filename="sauvegarde-zotero-\d{4}-\d{2}-\d{2}\.json\.gz"/.test(r.headers['Content-Disposition']),'nom de fichier');
 r=await h({httpMethod:'POST',headers:{}},{}); ok(r.statusCode===405,'POST refusé');
 process.env.ADMIN_EMAILS='autre@x.fr'; r=await h({httpMethod:'GET',headers:{authorization:'Bearer x'}},{clientContext:{user:{email:'a@b.fr'}}}); ok(r.statusCode===403,'hors liste → 403');
 console.log(fails.length?'ECHECS '+fails:'TOUT OK');
})();
