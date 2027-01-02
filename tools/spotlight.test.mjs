import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {recentYearTickIds,closestToSpotlight,targetFor,matchesTarget} from '../docs/spotlight-core.mjs';
import {makeObservationMap} from '../docs/map-observations.mjs';
const row=(id,taxonId,date,order,yearFirst=true,publicMapPoint=[10,20])=>({id,taxonId,name:'Syntetisk '+taxonId,date,order,yearFirst,publicMapPoint});
const a=row('a','1','2027-01-01',1),b=row('b','1','2027-01-02',2,false),c=row('c','2','2027-01-03',3),d=row('d','3','2027-01-05',4,true,null);
const css=readFileSync(new URL('../docs/style.css',import.meta.url),'utf8');
class FakeElement {
  constructor(tag='g',ns='http://www.w3.org/2000/svg'){this.tag=tag;this.namespaceURI=ns;this.attrs=new Map();this.children=[];this.handlers=new Map();this.dataset={};this.classes=new Set();this.classList={toggle:(k,on)=>{if(on)this.classes.add(k);else this.classes.delete(k)},contains:k=>this.classes.has(k)};}
  setAttribute(k,v){this.attrs.set(k,v);if(k==='class')this.classes=new Set(v.split(/\s+/));}
  removeAttribute(k){this.attrs.delete(k)}
  append(...x){this.children.push(...x)}
  replaceChildren(...x){this.children=x}
  addEventListener(k,f){this.handlers.set(k,f)}
  matches(){return true}
  fire(k,e={}){this.handlers.get(k)?.({preventDefault(){},pointerType:'mouse',...e});}
}
globalThis.document={createElementNS:(ns,tag)=>new FakeElement(tag,ns)};
function fixture(interactive=true){const svg=new FakeElement('svg'),calls=[];const m=makeObservationMap(svg,(...x)=>calls.push(x),{interactive});return {svg,m,calls,pins:()=>svg.children,active:()=>svg.children.filter(g=>g.classes.has('pin-pulsing')).map(g=>g.attrs.get('data-find')).sort()};}
test('specific find and species targets remain distinct',()=>{assert.equal(matchesTarget(a,targetFor('1',b)),false);assert.equal(matchesTarget(b,targetFor('1',b)),true);assert.equal(matchesTarget(a,targetFor('1')),true);assert.equal(matchesTarget(c,targetFor('1')),false);});
test('recent pulses include latest three calendar days and hidden latest anchor, never later non-first',()=>{assert.deepEqual([...recentYearTickIds([a,b,c,d])],['c','d']);assert.deepEqual([...recentYearTickIds([a,b])],['a']);assert.equal(recentYearTickIds([]).size,0);});
test('nearest scroll focus chooses actual row with variable heights and endpoints',()=>{const r=[{id:'a',top:0,bottom:80},{id:'b',top:80,bottom:220},{id:'c',top:220,bottom:300}];assert.equal(closestToSpotlight(r,10),'a');assert.equal(closestToSpotlight(r,150),'b');assert.equal(closestToSpotlight(r,280),'c');assert.equal(closestToSpotlight([],150),null);assert.equal(closestToSpotlight(r,Infinity),null);});
test('home map only pulses visible recent tick, no interactive role or focus',()=>{const f=fixture(false);f.m.render([a,b,c,d],{recentIds:recentYearTickIds([a,b,c,d])});assert.deepEqual(f.active(),['c']);assert.equal(f.pins().length,3);for(const g of f.pins()){assert.equal(g.attrs.has('role'),false);assert.equal(g.attrs.has('tabindex'),false);assert.equal(g.children.filter(x=>x.classes.has('pin-mark'))[0].tag,'circle');}});
test('scroll spotlight pulses exact find, including overlapping points; moving scroll clears prior selection',()=>{const f=fixture();f.m.render([a,b,c]);f.m.setSpotlight(a);assert.deepEqual(f.active(),['a']);f.pins().find(g=>g.attrs.get('data-find')==='b').fire('click');assert.deepEqual(f.active(),['b']);f.m.setSpotlight(c,{fromScroll:true});assert.deepEqual(f.active(),['c']);assert.equal(f.m.selected(),null);assert.equal(f.calls[0][1].id,'b');});
test('hidden position or layer has no pulse and never dims all visible points',()=>{const f=fixture();f.m.render([a,c]);f.m.setSpotlight(d);assert.deepEqual(f.active(),[]);assert.equal(f.svg.classes.has('has-highlight'),false);f.m.setSpotlight(b,{fromScroll:true});assert.deepEqual(f.active(),[]);assert.equal(f.svg.classes.has('has-highlight'),false);});
test('species focus + click keeps all visible taxa points while row focus selects the precise find',()=>{const f=fixture();f.m.render([a,b,c]);f.m.setSpotlight(c);const species=new FakeElement('button','html');f.m.bindButton(species,'1');species.fire('focus');assert.deepEqual(f.active(),['c']);assert.equal(f.pins().filter(x=>x.classes.has('is-highlighted')).length,3);species.fire('blur');assert.deepEqual(f.active(),['c']);species.fire('click');assert.deepEqual(f.active(),['a','b']);const exact=new FakeElement('button','html');f.m.bindButton(exact,'1',b);exact.fire('click');assert.deepEqual(f.active(),['b']);exact.fire('keydown',{key:'Escape'});assert.deepEqual(f.active(),['b']);});
test('SVG keyboard activates exact find, and touch does not create hover',()=>{const f=fixture();f.m.render([a,b,c]);f.m.setSpotlight(a);const g=f.pins().find(g=>g.attrs.get('data-find')==='c');g.fire('pointerenter',{pointerType:'touch'});assert.deepEqual(f.active(),['a']);g.fire('keydown',{key:'Enter'});assert.deepEqual(f.active(),['c']);assert.equal(f.calls[0][1].id,'c');});
test('style uses red 1.5-second ring and still ring for reduced motion; sticky layout, independent scrolling',()=>{assert.match(css,/\.pin-first \.pin-mark,\.pin-other \.pin-mark\{fill:#dc2626/);assert.match(css,/observation-red-pulse 1\.5s ease-out infinite/);assert.match(css,/prefers-reduced-motion:reduce\)\{\.observation-pin\.pin-pulsing \.pin-pulse\{animation:none;opacity:0\}/);assert.match(css,/\.find-map-column\{[^}]*position:sticky/);assert.match(css,/#f-list\{[^}]*overflow-y:auto/);});

test('pointer entering a neighbouring row after centering cannot move the pulse off the spotlight',()=>{const f=fixture();f.m.render([a,b,c]);const hidden=new FakeElement('button','html'),neighbour=new FakeElement('button','html');f.m.bindButton(hidden,d.taxonId,d);f.m.bindButton(neighbour,a.taxonId,a);f.m.setSpotlight(d);hidden.fire('click');neighbour.fire('pointerenter');assert.deepEqual(f.active(),[]);f.pins().find(g=>g.attrs.get('data-find')==='a').fire('pointerenter');assert.deepEqual(f.active(),[]);f.m.setSpotlight(c,{fromScroll:true});neighbour.fire('pointerenter');assert.deepEqual(f.active(),['c']);});
