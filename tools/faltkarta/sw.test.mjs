import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('../../docs/faltkarta/sw.js',import.meta.url),'utf8');
const scope='http://127.0.0.1:4184/faltkarta/',old='masa-v1.0-static-r3',next='masa-v1.0-static-r8-companion';
function environment(){
 const handlers={},db=new Map([[old,new Map()],['unrelated-cache',new Map()]]);let failAsset=null,network=true,called=[],skip=0,claim=0;
 const stores={keys:async()=>[...db.keys()],delete:async k=>db.delete(k),open:async k=>{if(!db.has(k))db.set(k,new Map());const m=db.get(k);return {put:async(r,s)=>m.set(r.url,s.clone()),match:async r=>m.get(r.url)?.clone()};}};
 function mime(url){return url.endsWith('.mjs')?'application/javascript':url.endsWith('.json')?'application/json':url.endsWith('.css')?'text/css':url.endsWith('.html')||url.endsWith('/')?'text/html':'application/octet-stream';}
 const ctx={URL,Request,Response,Headers,caches:stores,fetch:async req=>{called.push(req.url);if(!network)throw Error('offline');if(failAsset&&req.url.endsWith(failAsset))return new Response('',{status:503});return new Response(JSON.stringify({url:req.url}),{headers:{'Content-Type':mime(req.url)}});},self:{registration:{scope},addEventListener:(k,v)=>handlers[k]=v,skipWaiting:async()=>{skip++;},clients:{claim:async()=>{claim++;}}}};
 vm.runInNewContext(code,ctx);
 const event=async(name,request)=>{let promise;handlers[name]({request,waitUntil:p=>promise=p,respondWith:p=>promise=p});return promise?await promise:undefined;};
 return {db,event,called,status:()=>({skip,claim}),offline:()=>network=false,fail:x=>failAsset=x};
}
test('full install never skipWaiting, prior and unrelated caches survive until activate',async()=>{
 const env=environment();await env.event('install');assert.ok(env.db.has(old)&&env.db.has(next));assert.equal(env.status().skip,0);
 for(const item of ['field-core.mjs','field-store.mjs','field-companion.mjs','aggregate-view.mjs','map-data.json','../data/history.json','history-provenance.json','../year-card.mjs','../next-on-turn.mjs'])assert.ok(env.db.get(next).has(new URL(item,scope).href),item);
 await env.event('activate');assert.equal(env.db.has(old),false);assert.equal(env.db.has('unrelated-cache'),true);assert.equal(env.status().claim,1);
});
test('incomplete install deletes only candidate cache, leaves previous complete',async()=>{
 const env=environment();env.fail('field-store.mjs');await assert.rejects(env.event('install'));assert.ok(env.db.has(old));assert.ok(!env.db.has(next));assert.ok(env.db.has('unrelated-cache'));assert.deepEqual(env.status(),{skip:0,claim:0});
});
test('static offline responds to only exact allowed GET; public data network-first tagged on fallback',async()=>{
 const env=environment();await env.event('install');const u=new URL('../data/species.json',scope).href,req=new Request(u);const response=await env.event('fetch',req);assert.equal(response.headers.get('X-Masa-Offline'),null);
 env.offline();const offline=await env.event('fetch',req);assert.equal(offline.headers.get('X-Masa-Offline'),'1');
 assert.equal((await env.event('fetch',new Request(scope+'map-data.json'))).status,200);
 assert.equal((await env.event('fetch',new Request(new URL('../data/next.json',scope)))).status,503);
 assert.equal(await env.event('fetch',new Request('https://example.test/private')),undefined);
 assert.equal(await env.event('fetch',new Request(scope+'map-data.json',{method:'POST',body:'synthetic'})),undefined);
 assert.equal(await env.event('fetch',new Request(scope+'map-data.json?gps=synthetic')),undefined);
 assert.equal(env.called.some(x=>x.includes('gps=synthetic')),false);
});

test('offline navigation reload canonicalizes fragments only for root or index shell',async()=>{
 const env=environment();await env.event('install');env.offline();
 for(const page of [scope,scope+'index.html'])for(const fragment of ['','#field-map','#field-days','#field-places','#public-year','#field-history','#field-export']){
   const response=await env.event('fetch',{mode:'navigate',url:page+fragment,method:'GET'});
   assert.equal(response.status,200,page+fragment);
 }
 for(const bad of [scope+'?gps=synthetic#field-days',scope+'private#field-days','https://example.test/faltkarta/#field-days'])assert.equal(await env.event('fetch',{mode:'navigate',url:bad,method:'GET'}),undefined);
 assert.equal(await env.event('fetch',{mode:'cors',url:scope+'#field-days',method:'GET'}),undefined);
 // A single cached shell variant can still cover the other exact navigation.
 env.db.get(next).delete(scope);
 assert.equal((await env.event('fetch',{mode:'navigate',url:scope+'#field-days',method:'GET'})).status,200);
});

test('historical aggregate exact public endpoint is separately network-first and marked offline',async()=>{
 const env=environment();await env.event('install');const req=new Request(scope+'historical-aggregates.json');
 assert.equal((await env.event('fetch',req)).status,200);env.offline();
 assert.equal((await env.event('fetch',req)).headers.get('X-Masa-Offline'),'1');
 assert.equal(await env.event('fetch',new Request(scope+'historical-aggregates.json?private=synthetic')),undefined);
});
