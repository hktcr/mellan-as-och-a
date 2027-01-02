// Pure helpers: public observation IDs only, no inferred location or chronology.
export function targetFor(taxonId, row=null){
  return taxonId?{taxonId,findId:row?.id??null}:null;
}
export function matchesTarget(row,target){
  return !!target&&row.taxonId===target.taxonId&&(target.findId===null||row.id===target.findId);
}
export function sameTarget(a,b){
  return a===b||!!a&&!!b&&a.taxonId===b.taxonId&&a.findId===b.findId;
}
// Latest three calendar days measured from the latest published year tick,
// including explicitly position-hidden ticks; no older tick is promoted when a point is hidden.
export function recentYearTickIds(rows,days=3){
  const ticks=rows.filter(r=>r.yearFirst===true);
  if(!ticks.length||!Number.isInteger(days)||days<1)return new Set();
  const newest=ticks.reduce((max,r)=>r.date>max?r.date:max,'');
  const time=Date.parse(newest+'T00:00:00Z');
  if(!Number.isFinite(time))return new Set();
  const cutoff=new Date(time-(days-1)*86400000).toISOString().slice(0,10);
  return new Set(ticks.filter(r=>r.date>=cutoff&&r.date<=newest).map(r=>r.id));
}
export function closestToSpotlight(items,focusY){
  if(!Number.isFinite(focusY))return null;
  let best=null,dist=Infinity;
  for(const item of items){
    if(!Number.isFinite(item.top)||!Number.isFinite(item.bottom)||item.bottom<item.top)continue;
    const next=Math.abs((item.top+item.bottom)/2-focusY);
    if(next<dist){best=item.id;dist=next;}
  }
  return best;
}
