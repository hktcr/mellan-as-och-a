import {test} from 'node:test';
import assert from 'node:assert/strict';
const NS='http://www.w3.org/2000/svg';
class Dom {
 constructor(tag='div',id='',ns='html'){this.tag=tag;this.id=id;this.namespaceURI=ns;this.attrs=new Map();this.children=[];this.handlers=new Map();this.dataset={};this.style={vars:new Map(),setProperty:(k,v)=>this.style.vars.set(k,v)};this.classes=new Set();this.classList={toggle:(k,on)=>{if(on)this.classes.add(k);else this.classes.delete(k)},contains:k=>this.classes.has(k)};this.value='';this.checked=true;this.hidden=false;this.clientHeight=240;this.scrollTop=0;}
 set className(v){this.classes=new Set(v.split(/\s+/))}get className(){return [...this.classes].join(' ')}
 setAttribute(k,v){this.attrs.set(k,v);if(k==='class')this.className=v;}removeAttribute(k){this.attrs.delete(k)}
 append(...xs){for(const x of xs){x.parent=this;this.children.push(x)}}replaceChildren(...xs){this.children=[];this.append(...xs)}
 addEventListener(k,f){const a=this.handlers.get(k)||[];a.push(f);this.handlers.set(k,a)}
 fire(k,extra={}){for(const f of this.handlers.get(k)||[])f({target:this,preventDefault(){},pointerType:'mouse',...extra});}
 contains(x){return this===x||this.children.some(c=>c.contains(x))}matches(){return true}focus(){this.fire('focus')}
 querySelector(q){return this.children.find(x=>x.tag===q)||this.children.map(x=>x.querySelector(q)).find(Boolean)||null}
 get offsetHeight(){if(this.tag==='article')return this.children.length>2?110:86;if(this.classes.has('first')||this.classes.has('last'))return parseFloat(this.parent?.style.vars.get(this.classes.has('first')?'--first-pad':'--last-pad'))||0;return 0;}
 getBoundingClientRect(){if(this.id==='f-list')return{top:100,bottom:340};if(this.tag==='article'){const previous=this.parent.children.slice(0,this.parent.children.indexOf(this));const top=100+previous.reduce((a,x)=>a+x.offsetHeight,0)-this.parent.scrollTop;return{top,bottom:top+this.offsetHeight};}return{top:0,bottom:0};}
}
const row=(id,taxonId,order,yearFirst=true,publicMapPoint=[200,200])=>({id,taxonId,name:taxonId==='1'?'Syntetisk Alfa':taxonId==='2'?'Syntetisk Beta':'Syntetisk Gles',date:'2027-01-0'+order,order,yearFirst,verified:true,visibility:'public',positionApproved:publicMapPoint!==null,publicMapPoint,municipality:publicMapPoint?'Åstorp':'',zones:publicMapPoint?['as']:[]});
const a=row('a','1',1,true,[200,200]),b=row('b','1',2,false,[500,500]),c=row('c','2',3,true,[1000,1000]),d=row('d','3',4,true,null);
const fixture={schemaVersion:1,year:2027,boundaryVersion:'MASA-2027-FYRA-V1.0',status:'ready',finds:[a,b,c,d]};
const ids=new Map();for(const id of ['f-list','f-species','f-from','f-to','f-municipality','f-zone','f-places','f-first','f-other','f-species-toggle','f-species-panel','f-species-list','f-map-image','f-menu','f-done','f-reset','f-active','f-scroll-wrap','f-spotlight','f-pins','f-detail','f-species-empty','f-count','f-empty','f-map-status','f-follow','f-map-content','f-zoom-note'])ids.set(id,new Dom('div',id,id==='f-pins'?NS:'html'));
ids.get('f-menu').append(new Dom('summary'));ids.get('f-follow').checked=false;
const D=id=>ids.get(id);const documentRoot=new Dom('document');globalThis.document={getElementById:D,createElement:tag=>new Dom(tag),createElementNS:(ns,tag)=>new Dom(tag,'',ns),addEventListener:(...x)=>documentRoot.addEventListener(...x)};
globalThis.window={addEventListener(){}};globalThis.ResizeObserver=class{observe(){}};
let frames=[];globalThis.requestAnimationFrame=f=>{frames.push(f);return frames.length};const flush=()=>{const f=frames;frames=[];for(const x of f)x()};
globalThis.fetch=async()=>({ok:true,json:async()=>fixture});
const active=()=>D('f-list').children.find(x=>x.classes.has('is-spotlight'))?.dataset.find;
const pulse=()=>D('f-pins').children.filter(x=>x.classes.has('pin-pulsing')).map(x=>x.attrs.get('data-find')).sort();
const card=id=>D('f-list').children.find(x=>x.dataset.find===id);
function scrollTo(id){const x=card(id).getBoundingClientRect();D('f-list').scrollTop+=((x.top+x.bottom)/2-220);D('f-list').fire('scroll');flush();}
test('actual finds module: initial, scroll, exact map selection, keyboard focus, layers and empty filter',async()=>{
 await import('../docs/finds.js?synthetic-test');await new Promise(r=>setImmediate(r));
 assert.equal(D('f-scroll-wrap').hidden,false);assert.equal(D('f-map-content').style.vars.get('--map-zoom'),'1');D('f-follow').checked=true;D('f-follow').fire('change');assert.equal(D('f-map-content').style.vars.get('--map-zoom'),'1');assert.match(D('f-zoom-note').textContent,/Ingen visbar/);assert.equal(active(),'d');assert.deepEqual(pulse(),[]);assert.match(D('f-detail').textContent,/Position visas inte/);card('c').querySelector('button').fire('pointerenter');assert.deepEqual(pulse(),[]);
 scrollTo('c');assert.equal(active(),'c');assert.deepEqual(pulse(),['c']);assert.equal(D('f-map-content').style.vars.get('--map-zoom'),'2.35');assert.match(D('f-zoom-note').textContent,/Följer fyndet/);assert.equal(card('c').querySelector('button').attrs.get('aria-current'),'true');
 D('f-pins').children.find(x=>x.attrs.get('data-find')==='b').fire('click');assert.equal(active(),'b');assert.deepEqual(pulse(),['b']);card('a').querySelector('button').fire('pointerenter');assert.deepEqual(pulse(),['b']);
 card('a').querySelector('button').fire('focus');assert.equal(active(),'a');assert.deepEqual(pulse(),['a']);scrollTo('c');assert.deepEqual(pulse(),['c']);
 D('f-first').checked=false;D('f-first').fire('change');assert.equal(active(),'c');assert.deepEqual(pulse(),[]);assert.match(D('f-detail').textContent,/dold i valt kartlager/);assert.equal(D('f-map-content').style.vars.get('--map-zoom'),'1');
 D('f-species').value='alfa';D('f-species').fire('input');assert.equal(active(),'b');assert.deepEqual(pulse(),['b']);assert.equal(D('f-count').textContent,'2 fynd');assert.equal(D('f-map-content').style.vars.get('--map-zoom'),'2.35');D('f-follow').checked=false;D('f-follow').fire('change');assert.equal(D('f-map-content').style.vars.get('--map-zoom'),'1');
 D('f-species').value='matchar-inte';D('f-species').fire('input');assert.equal(D('f-scroll-wrap').hidden,true);assert.equal(D('f-empty').hidden,false);assert.deepEqual(pulse(),[]);
});
