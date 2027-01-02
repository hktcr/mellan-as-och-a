import {MAP_SIZE,validPoint} from './observation-core.mjs';
// Shared exact public display points, never cluster on withheld or inferred coordinates.
export function groupPublicPoints(rows){
 const groups=new Map();
 for(const row of rows){
  if(!validPoint(row.publicMapPoint))continue;
  const key=row.publicMapPoint.join(',');
  let g=groups.get(key);
  if(!g){g={point:row.publicMapPoint,rows:[]};groups.set(key,g);}
  g.rows.push(row);
 }
 return [...groups.values()].map(g=>({...g,rows:g.rows.sort((a,b)=>a.order-b.order)}));
}
// Size increases logarithmically with visible records, with a hard visual cap.
// This is record count, not number of individuals, and uses the active filters.
export function pinRadius(count){
 return Math.min(42,20+5*Math.log2(Math.max(1,Number.isFinite(count)?count:1)));
}
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
export const OVERVIEW=Object.freeze({scale:1,x:0,y:0,markerScale:1});
export function followView(point,enabled=true){
 if(!enabled||!validPoint(point))return {...OVERVIEW};
 const scale=2.35,[w,h]=MAP_SIZE;
 // Percent of the unscaled map frame. Keep the viewport entirely inside the map.
 return {scale,x:clamp(50-100*scale*point[0]/w,100*(1-scale),0),
  y:clamp(50-100*scale*point[1]/h,100*(1-scale),0),markerScale:1/scale};
}
