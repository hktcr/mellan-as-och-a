// Public, manually verified records only. Never infer an actual year-first from public rows.
export const PROJECT_YEAR = 2027;
export const BOUNDARY = 'MASA-2027-FYRA-V1.0';
export const MAP_SIZE = Object.freeze([1800,1919]);
const municipalities = new Set(['Åstorp','Bjuv','Klippan','Svalöv']);
const zones = new Set(['as','a','overgang']);
const topKeys = new Set(['schemaVersion','year','boundaryVersion','status','finds']);
const rowKeys = new Set(['id','taxonId','name','date','order','yearFirst','verified','visibility','positionApproved','publicMapPoint','municipality','zones','locality']);
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const allowed = (x,keys) => Object.keys(x).every(k=>keys.has(k));
const text = (x,max=100) => typeof x === 'string' && x.trim() === x && x.length > 0 && x.length <= max && !/[\x00-\x1f\x7f]/.test(x);
const validDate = x => typeof x==='string' && /^2027-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x+'T00:00:00Z')) && new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
export const validPoint = p => Array.isArray(p) && p.length===2 && p.every(Number.isFinite) && p[0]>=0 && p[0]<=MAP_SIZE[0] && p[1]>=0 && p[1]<=MAP_SIZE[1];
export function validatePublicFinds(doc) {
  if (!object(doc) || !allowed(doc,topKeys) || doc.schemaVersion!==1 || doc.year!==PROJECT_YEAR || doc.boundaryVersion!==BOUNDARY || !['not-imported','ready'].includes(doc.status) || !Array.isArray(doc.finds) || (doc.status==='not-imported' && doc.finds.length)) throw new Error('Ogiltigt publikt fyndunderlag');
  const ids=new Set(), orders=new Set(), species=new Map(), firsts=new Set();
  for (const r of doc.finds) {
    if (!object(r) || !allowed(r,rowKeys) || !text(r.id,64) || !/^[A-Za-z0-9_-]+$/.test(r.id) || !text(r.taxonId,20) || !/^\d+$/.test(r.taxonId) || !text(r.name) || !validDate(r.date) || !Number.isSafeInteger(r.order) || r.order<1 || typeof r.yearFirst!=='boolean' || r.verified!==true || r.visibility!=='public' || typeof r.positionApproved!=='boolean' || !(r.publicMapPoint===null||validPoint(r.publicMapPoint)) || r.positionApproved!==validPoint(r.publicMapPoint) || !Array.isArray(r.zones) || new Set(r.zones).size!==r.zones.length || !r.zones.every(x=>zones.has(x))) throw new Error('Ogiltig eller ej uttryckligen publik fyndpost');
    if (ids.has(r.id)||orders.has(r.order)) throw new Error('Dubblett av publikt fynd eller ordningsnummer');
    ids.add(r.id); orders.add(r.order);
    if (r.publicMapPoint===null) {
      if (r.municipality!=='' || r.zones.length || r.locality!==undefined) throw new Error('Utelämnad position får inte ha platsmetadata');
    } else if (!(r.municipality==='' || municipalities.has(r.municipality)) || (r.locality!==undefined && !text(r.locality,120))) throw new Error('Ogiltig publik platsinformation');
    if (species.has(r.taxonId) && species.get(r.taxonId)!==r.name) throw new Error('Motstridigt artnamn för taxon');
    species.set(r.taxonId,r.name);
    if (r.yearFirst) { if(firsts.has(r.taxonId)) throw new Error('Flera årskryss för samma taxon'); firsts.add(r.taxonId); }
  }
  const rows=[...doc.finds].sort((a,b)=>a.order-b.order);
  const seen=new Set(); let prevDate='';
  for (const r of rows) {
    if (r.date<prevDate) throw new Error('Publik ordning motsäger fynddatum');
    if (r.yearFirst && seen.has(r.taxonId)) throw new Error('Årskryss får inte vara ett senare känt fynd');
    seen.add(r.taxonId); prevDate=r.date;
  }
  return {status:doc.status, rows};
}
export async function loadPublicFinds(url) {
  const response=await fetch(url,{credentials:'same-origin'});
  if(!response.ok) throw new Error('Fyndunderlaget kunde inte läsas');
  return validatePublicFinds(await response.json());
}
export const latestVisible = rows => rows.reduce((last,r)=>validPoint(r.publicMapPoint) && (!last || r.order>last.order) ? r : last,null);
export const visiblePoints = (rows, layers) => rows.filter(r=>validPoint(r.publicMapPoint) && (r.yearFirst?layers.first:layers.other));
export function filterFinds(rows,{species='',from='',to='',municipality='',zone=''}={}) {
  const needle=species.trim().toLocaleLowerCase('sv');
  return rows.filter(r=>r.name.toLocaleLowerCase('sv').includes(needle) && (!from||r.date>=from) && (!to||r.date<=to) && (!municipality||r.municipality===municipality) && (!zone||(zone==='both'?r.zones.includes('as')&&r.zones.includes('a'):r.zones.includes(zone))));
}
export function groupSpecies(rows, visible) {
  const groups=new Map();
  for(const r of rows){let g=groups.get(r.taxonId);if(!g){g={taxonId:r.taxonId,name:r.name,total:0,visible:0};groups.set(r.taxonId,g)}g.total++;}
  for(const r of visible){const g=groups.get(r.taxonId);if(g)g.visible++;}
  return [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,'sv'));
}
export const formattedDate = value => new Intl.DateTimeFormat('sv-SE',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(value+'T00:00:00Z'));
export const countLabel = (n, singular, plural) => `${n} ${n===1?singular:plural}`;
