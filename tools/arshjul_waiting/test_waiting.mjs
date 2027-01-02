import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {waitingData,mountWaitingGallery} from '../../docs/arshjul/waiting-ui.mjs';
const rootDir=fileURLToPath(new URL('../../docs/arshjul/',import.meta.url));
const input=JSON.parse(readFileSync(rootDir+'wheel-data.json','utf8'));
const html=readFileSync(rootDir+'index.html','utf8');
function fixture(){
 const nodes=new Map(),doc={createElement:()=>node()};
 function node(){return {ownerDocument:doc,disabled:false,hidden:false,value:'bad',textContent:'bad',children:['fake'],replaceChildren(...x){this.children=x;}}}
 const radios=[node(),node(),node(),node()];
 return {nodes,radios,querySelector(q){if(!nodes.has(q))nodes.set(q,node());return nodes.get(q);},querySelectorAll(){return radios;}};
}
function assertLocked(r){
 for(const q of ['input[data-search]','select[data-species]','select[data-month]','select[data-day]'])assert.equal(r.nodes.get(q).disabled,true);
 assert.ok(r.radios.every(x=>x.disabled));assert.equal(r.nodes.get('[data-gallery-detail]').hidden,true);
 for(const q of ['[data-wheel-cards]','[data-chart]','[data-table]','[data-legend]'])assert.deepEqual(r.nodes.get(q).children,[]);
 assert.equal(r.nodes.get('[data-table]').hidden,true);
 assert.match(r.nodes.get('[data-status]').textContent,/Inga arter eller värden visas/);
}
test('exact waiting schema and no production test data',()=>{
 assert.equal(waitingData(input),true);
 assert.deepEqual(input.rows,[]);assert.equal(input.source,null);
 assert.deepEqual(readdirSync(rootDir).sort(),['gallery.css','index.html','waiting-ui.mjs','wheel-data.json','wheel.css']);
 assert.doesNotMatch(html,/mountSynthetic|Ficticia|Testfågel|fixture/);
 assert.match(html,/mountWaitingGallery/);
});
test('untrusted envelopes cannot open gallery',async()=>{
 for(const x of [null,{...input,rows:[{name:'Fake'}]},{...input,status:'ready'},{...input,publicationReady:true},{...input,source:{}},{...input,coverage:{}},{...input,reason:'synthetic-band-preview'},{...input,boundaryVersion:'wrong'}]){
  assert.equal(waitingData(x),false);
  const f=fixture();assert.equal(await mountWaitingGallery(f,{fetcher:async()=>({ok:true,json:async()=>x})}),'invalid-or-unavailable');assertLocked(f);
 }
});
test('exact valid shape stays disabled; same origin fetch only',async()=>{
 const f=fixture();let calls=0;
 const p=mountWaitingGallery(f,{fetcher:async(url,options)=>{calls++;assert.equal(url,'./wheel-data.json');assert.equal(options.cache,'no-store');return{ok:true,json:async()=>input};}});
 assertLocked(f);assert.equal(await p,'waiting');assertLocked(f);assert.equal(calls,1);
});
test('HTTP failure and bad JSON remain disabled',async()=>{
 for(const fetcher of [async()=>({ok:false}),async()=>{throw Error('network')},async()=>({ok:true,json:async()=>{throw Error('bad JSON')}})]){
  const f=fixture();assert.equal(await mountWaitingGallery(f,{fetcher}),'invalid-or-unavailable');assertLocked(f);
 }
});
test('static no-script default is honest; four area controls disabled',()=>{
 assert.match(html,/role="status">Årshjulets historik är ännu inte godkänd/);
 for(const value of ['whole','ridge','valley','compare'])assert.match(html,new RegExp('value="'+value+'"[^>]*disabled'));
 assert.match(html,/<input data-search[^>]*disabled/);
 assert.match(html,/<section[^>]*data-gallery-detail hidden/);
 assert.match(html,/<noscript>/);
 assert.match(html,/Ej redovisat|ej redovisat/);
});
