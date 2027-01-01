// Only allow-listed public GETs. Never cache local register, GPS, backups, or external/auth requests.
const CACHE='masa-v1.0-static-r8-companion', PUBLIC='masa-field-public-r1';
const ASSETS=['./','./index.html','./style.css','./geo.mjs','./app.mjs','./field-core.mjs','./field-store.mjs','./field-companion.mjs','./aggregate-view.mjs','./map-data.json','./terrain.webp','./icon-192.png','./icon-512.png','./manifest.webmanifest','./testfall-v1.json','../observation-core.mjs','../year-card.mjs','../next-on-turn.mjs','../data/history.json','./history-provenance.json'];
const absolute=x=>new URL(x,self.registration.scope).href;
const shellURLs=[absolute('./'),absolute('./index.html')];
const allowed=new Set(ASSETS.map(absolute)),publicURLs=new Set(['../data/species.json','../data/next.json','../data/finds.json','./historical-aggregates.json'].map(absolute));
function valid(path,res){
 if(!res.ok||res.redirected)return false;const ct=res.headers.get('content-type')||'';
 if(path.endsWith('.mjs'))return /javascript|ecmascript/i.test(ct);
 if(path.endsWith('.json'))return /json/i.test(ct);
 if(path.endsWith('.css'))return /css/i.test(ct);
 if(path.endsWith('.html')||path.endsWith('/'))return /html/i.test(ct);
 return true;
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 try{for(const path of ASSETS){
  const req=new Request(absolute(path),{cache:'reload',credentials:'same-origin'}),res=await fetch(req);
  if(!valid(path,res))throw Error('Asset not available: '+path);
  await cache.put(req,res);
 }}catch(e){await caches.delete(CACHE);throw e;}
 // No skipWaiting. Existing tabs continue with their intact previous static cache.
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 // Delete only old versioned static caches after successful install and normal activation.
 for(const key of await caches.keys())if((key.startsWith('masa-v0.1-static-')||key.startsWith('masa-v1.0-static-'))&&key!==CACHE)await caches.delete(key);
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const req=event.request;if(req.method!=='GET')return;
 // A navigation reload may retain an anchor in Request.url. Canonicalize only
 // the two exact same-origin shell navigations; never widen the data cache.
 if(req.mode==='navigate'){
   const key=new URL(req.url);key.hash='';
   if(shellURLs.includes(key.href)){
     event.respondWith((async()=>{
       const cache=await caches.open(CACHE);
       for(const url of [key.href,...shellURLs.filter(x=>x!==key.href)]){
         const response=await cache.match(new Request(url,{credentials:'same-origin'}));
         if(response)return response;
       }
       return fetch(req);
     })());
     return;
   }
 }
 if(allowed.has(req.url)){event.respondWith((async()=>{const cache=await caches.open(CACHE),cached=await cache.match(req);if(cached)return cached;return fetch(req);})());return;}
 if(!publicURLs.has(req.url))return;
 event.respondWith((async()=>{
  const cache=await caches.open(PUBLIC);
  try{
   const res=await fetch(new Request(req,{cache:'no-store'}));if(!valid(req.url,res))throw Error('Public data unavailable');
   try{await cache.put(req,res.clone());}catch{/* do not hide a valid network response if cache is full */}
   return res;
  }catch{
   const cached=await cache.match(req);if(!cached)return new Response(null,{status:503});
   const headers=new Headers(cached.headers);headers.set('X-Masa-Offline','1');
   return new Response(await cached.arrayBuffer(),{status:200,headers});
  }
 })());
});
