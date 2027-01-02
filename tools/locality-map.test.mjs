import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groupPublicPoints,pinRadius,followView,OVERVIEW} from '../docs/locality-map-core.mjs';
import {readFileSync} from 'node:fs';
const r=(id,point,order)=>({id,publicMapPoint:point,order});
test('groups by exact approved display coordinates, never a hidden or nearby location',()=>{
 const groups=groupPublicPoints([r('c',[100,100],3),r('a',[100,100],1),r('b',[101,100],2),r('d',null,4)]);
 assert.equal(groups.length,2);assert.deepEqual(groups[0].rows.map(q=>q.id),['a','c']);assert.deepEqual(groups[1].rows.map(q=>q.id),['b']);
 assert.equal(groupPublicPoints([r('d',null,4)]).length,0);
});
test('radius grows gradually with observation count and is bounded',()=>{
 assert.equal(pinRadius(1),20);assert.equal(pinRadius(4),30);assert.equal(pinRadius(40000),42);assert.ok(pinRadius(8)>pinRadius(4));assert.ok(pinRadius(2)>pinRadius(1));assert.ok(pinRadius(2)<pinRadius(4));
});
test('zoom centers visible point where possible, clamps every edge, resets for hidden or disabled',()=>{
 assert.deepEqual(followView(null,true),OVERVIEW);assert.deepEqual(followView([900,960],false),OVERVIEW);assert.deepEqual(followView([NaN,2]),OVERVIEW);
 for(const p of [[0,0],[1800,1919],[900,960],[446,576],[322,531]]){
  const v=followView(p);assert.equal(v.scale,2.35);assert.ok(v.x<=0&&v.x>=100*(1-v.scale));assert.ok(v.y<=0&&v.y>=100*(1-v.scale));
  assert.ok(Math.abs(v.scale*v.markerScale-1)<1e-10);
  const sx=v.x+100*v.scale*p[0]/1800,sy=v.y+100*v.scale*p[1]/1919;assert.ok(sx>=-1e-9&&sx<=100+1e-9&&sy>=-1e-9&&sy<=100+1e-9);
  if(p[0]===900)assert.ok(Math.abs(sx-50)<1e-10);
 }
});
test('zoom overlay shares image frame and has reduced-motion override',()=>{
 const html=readFileSync(new URL('../docs/fynd/index.html',import.meta.url),'utf8'),css=readFileSync(new URL('../docs/style.css',import.meta.url),'utf8');
 assert.match(html,/id="f-follow"/);assert.match(html,/id="f-map-content"><img[^>]+><svg[^>]+><\/svg><\/div><\/div>/);
 assert.match(css,/find-map-content\{[^}]*transition:transform 560ms/);
 assert.match(css,/prefers-reduced-motion:reduce\)\{\.find-map-content,\.find-map-content \.pin-size\{transition:none\}/);
});

test('Kvidinge generalization is exactly the existing public town centroid, with no inferred subarea',()=>{const map=JSON.parse(readFileSync(new URL('../docs/faltkarta/map-data.json',import.meta.url)));const [name,e,n]=map.towns.find(t=>t[0]==='Kvidinge');const point=[Math.round(.8699149417880108+(e-370990)*1919/32420),Math.round((6232590-n)*1919/32420)];assert.deepEqual(point,[446,576]);const rows=JSON.parse(readFileSync(new URL('../docs/data/finds.json',import.meta.url))).finds.filter(r=>r.locality==='Kvidinge (generell lokalmarkering)');assert.ok(rows.length>=4);for(const r of rows){assert.deepEqual(r.publicMapPoint,point);assert.deepEqual(r.zones,[]);assert.equal(r.municipality,'Åstorp');}});
