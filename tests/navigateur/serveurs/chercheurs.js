const ROOT=require('path').join(__dirname,'../../..');
const http=require('http'),fs=require('fs'),path=require('path');
process.env.ADMIN_EMAILS='admin@labo.fr';
const stores={};
require.cache[require.resolve(ROOT+'/node_modules/@netlify/blobs')]={id:'x',filename:'x',loaded:true,exports:{connectLambda(){},getStore({name}){const m=stores[name]=stores[name]||{};return{async get(k,o){const v=m[k];if(v==null)return null;return o&&o.type==='json'?JSON.parse(v):v},async setJSON(k,v){m[k]=JSON.stringify(v)},async delete(k){delete m[k]},async list(o){return{blobs:Object.keys(m).filter(k=>!o||!o.prefix||k.startsWith(o.prefix)).map(key=>({key}))}}}}}};
const H=require(ROOT+'/netlify/functions/admin-chercheurs.js').handler;
const ctx={clientContext:{user:{email:'admin@labo.fr'}}};
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
http.createServer((req,res)=>{
  if(req.url.startsWith('/.netlify/functions/admin-chercheurs')){let b='';req.on('data',d=>b+=d);req.on('end',async()=>{
    const r=await H({httpMethod:req.method,headers:{authorization:'Bearer t'},body:b||undefined,queryStringParameters:{}},ctx);
    res.writeHead(r.statusCode,r.headers||{});res.end(r.body)});return}
  if(req.url==='/__state'){res.end(JSON.stringify(Object.keys(stores.chercheurs||{}).length));return}
  let p=decodeURIComponent(req.url.split('?')[0]);const f=path.join(ROOT,p==='/'?'index.html':p);
  fs.readFile(f,(e,d)=>{if(e){res.writeHead(404);res.end();return}res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream'});res.end(d)});
}).listen(8811);
