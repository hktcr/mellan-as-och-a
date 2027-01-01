import {loadPublicFinds,filterFinds,countLabel,formattedDate,visiblePoints,groupSpecies} from './observation-core.mjs';
import {makeObservationMap,observationDescription} from './map-observations.mjs';

const $=id=>document.getElementById(id);
const list=$('f-list'),fields=['f-species','f-from','f-to','f-municipality','f-zone'].map($);
const places=$('f-places'),first=$('f-first'),other=$('f-other'),listToggle=$('f-species-toggle'),panel=$('f-species-panel'),speciesList=$('f-species-list'),mapImage=$('f-map-image');
let data=null;
const menu=$('f-menu'),summary=menu.querySelector('summary');
function closeMenu(){menu.open=false;summary.focus({preventScroll:true})}
function indicate(){
  const n=fields.filter(f=>f.value.trim()).length+[places,first,other].filter(f=>!f.checked).length;
  $('f-active').textContent=n?' · '+n+' val':'';
}
menu.addEventListener('input',indicate);
menu.addEventListener('keydown',e=>{
  if(e.key==='Escape'||(e.key==='Enter'&&e.target===fields[0])){e.preventDefault();closeMenu()}
});
for(const type of ['click','focusin'])document.addEventListener(type,e=>{
  if(menu.open&&!menu.contains(e.target))menu.open=false;
});
$('f-done').onclick=closeMenu;
$('f-reset').onclick=()=>{
  fields.forEach(f=>f.value='');
  for(const layer of [places,first,other])layer.checked=true;
  if(data)map.clear();
  renderPlaces();indicate();apply();
};
indicate();
const map=makeObservationMap($('f-pins'),(key,row)=>{
  const species=key?data?.rows.find(r=>r.taxonId===key):null;
  $('f-detail').textContent=species?`${row?observationDescription(row):species.name}. ${countLabel(map.pointsFor(key).length,'synlig punkt','synliga punkter')}.`:'';
});
const add=(tag,value,parent)=>{const e=document.createElement(tag);e.textContent=value;parent.append(e);return e;};
function renderPlaces(){
  mapImage.src=places.checked?mapImage.dataset.named:mapImage.dataset.unnamed;
  mapImage.alt=places.checked?'Projektområdet med terräng, vägar, vatten, orter och besökspunkter.':'Samma projektområde med terräng, vägar och vatten, utan ortsnamn och besökspunkter.';
}
function apply(){
  if(!data)return;
  const [species,from,to,municipality,zone]=fields.map(x=>x.value);
  const rows=filterFinds(data.rows,{species,from,to,municipality,zone});
  const points=visiblePoints(rows,{first:first.checked,other:other.checked});
  const groups=groupSpecies(rows,points);
  if(map.selected()&&!groups.some(g=>g.taxonId===map.selected()))map.clear();
  const latest=map.render(points);
  map.resetButtons();
  speciesList.replaceChildren();
  for(const g of groups){
    const li=add('li','',speciesList),b=add('button','',li);b.type='button';b.className='map-species-button';
    add('span',g.name,b);
    const count=add('span',`${countLabel(g.visible,'synlig','synliga')} / ${g.total} i urvalet`,b);count.className='map-species-count';
    map.bindButton(b,g.taxonId);
  }
  $('f-species-empty').hidden=groups.length>0;
  $('f-species-empty').textContent=data.status==='not-imported'?'Inga publicerade fynd ännu.':'Inga arter i detta urval.';
  list.replaceChildren();
  $('f-count').hidden=!rows.length;
  $('f-count').textContent=countLabel(rows.length,'fynd','fynd');$('f-count').setAttribute('aria-live','polite');$('f-empty').hidden=rows.length>0;
  $('f-empty').textContent=data.status==='not-imported'?'Inga publicerade fynd ännu.':data.rows.length?'Inga fynd i detta urval.':'Inga verifierade publika fynd för 2027.';
  $('f-map-status').textContent=latest?`${countLabel(points.length,'synlig punkt','synliga punkter')}. Senaste: ${observationDescription(latest)}.`:rows.length?'Inga synliga fynd i valda kartlager eller urvalet saknar visbara positioner.':'';
  for(const r of [...rows].reverse()){
    const a=add('article','',list);a.className='found-item';
    const h=add('h3','',a),b=add('button',r.name,h);b.type='button';b.className='map-species-button found-select';map.bindButton(b,r.taxonId,r);
    add('p',formattedDate(r.date)+(r.municipality?' · '+r.municipality:'')+' · '+(r.yearFirst?'Årskryss':'Övrigt fynd'),a);
    if(r.locality)add('p',r.locality,a);
    if(!r.publicMapPoint)add('p','Position visas inte.',a);
  }
  const key=map.selected();$('f-detail').textContent=key?`${data.rows.find(r=>r.taxonId===key)?.name??''}: ${countLabel(map.pointsFor(key).length,'synlig punkt','synliga punkter')}.`:'';
}
places.addEventListener('change',renderPlaces);
first.addEventListener('change',apply);other.addEventListener('change',apply);
listToggle.addEventListener('click',()=>{panel.hidden=!panel.hidden;listToggle.setAttribute('aria-expanded',String(!panel.hidden));listToggle.textContent=panel.hidden?'Visa artlista':'Dölj artlista';});
fields.forEach(f=>f.addEventListener('input',apply));
loadPublicFinds('../data/finds.json').then(value=>{data=value;apply();}).catch(()=>{
  $('f-empty').hidden=false;$('f-empty').textContent='Det publika fyndunderlaget kunde inte läsas eller godkändes inte. Inga fynd visas.';
  $('f-species-empty').textContent='Artlistan kunde inte läsas.';
  $('f-map-status').textContent='Inga fyndpunkter kunde läsas.';
});
