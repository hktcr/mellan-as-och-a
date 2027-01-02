// Release subset: no function can render observations, species or synthetic fixtures.
const selectorKeys=['[data-status]','[data-gallery-status]','[data-gallery-legend]','input[data-search]','select[data-species]','select[data-month]','select[data-day]','[data-wheel-cards]','[data-gallery-detail]','[data-chart]','[data-table]','[data-detail]','[data-summary]','[data-detail-title]','[data-legend]','[data-period]'];
const normal='Årshjulets historik är ännu inte godkänd för visning. Inga arter eller värden visas.';
const invalid='Årshjulets historik är otillgänglig eller inte godkänd. Inga arter eller värden visas.';
export function waitingData(x){
 return !!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')==='boundaryVersion,coverage,reason,rows,schemaVersion,source,status'&&x.schemaVersion===1&&x.boundaryVersion==='MASA-2027-FYRA-V1.0'&&x.status==='not-produced'&&x.reason==='publication-review-pending'&&x.source===null&&x.coverage===null&&Array.isArray(x.rows)&&x.rows.length===0;
}
function lock(root,failed=false){
 const [status,galleryStatus,galleryLegend,search,species,month,day,cards,panel,chart,table,detail,summary,heading,legend,period]=selectorKeys.map(q=>root.querySelector(q));
 // Fixed text only, never write input data or interpolate errors into DOM.
 status.textContent=failed?invalid:normal;
 galleryStatus.textContent='Artgalleriet inväntar granskat historikunderlag.';
 galleryLegend.textContent='Inga intervall redovisas.';
 cards.replaceChildren();panel.hidden=true;search.value='';heading.textContent='Artens årshjul';
 for(const x of [search,species,month,day,...root.querySelectorAll('input[name="wheel-mode"]')])x.disabled=true;
 // HTML already provides the static waiting option. Preserve or recreate only fixed text.
 const option=species.ownerDocument.createElement('option');option.textContent='Artunderlag inväntas';species.replaceChildren(option);
 month.replaceChildren();day.replaceChildren();chart.replaceChildren();table.replaceChildren();table.hidden=true;legend.replaceChildren();
 summary.textContent='Inga godkända värden.';detail.textContent='Inga godkända historiska värden att visa.';
 period.textContent='Källa och period: ej verifierad för årshjulet. Ingen export eller import aktiv.';
}
export async function mountWaitingGallery(root,{fetcher=globalThis.fetch}={}){
 lock(root);
 try{
  const response=await fetcher('./wheel-data.json',{cache:'no-store'});
  if(!response.ok||!waitingData(await response.json()))throw Error('Invalid waiting envelope');
  return 'waiting';
 }catch{lock(root,true);return 'invalid-or-unavailable';}
}
