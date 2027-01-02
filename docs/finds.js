import {loadPublicFinds,filterFinds,countLabel,formattedDate,visiblePoints,groupSpecies} from './observation-core.mjs';
import {makeObservationMap,observationDescription} from './map-observations.mjs?v=locality03';
import {closestToSpotlight} from './spotlight-core.mjs';
import {groupPublicPoints,followView} from './locality-map-core.mjs';

const $=id=>document.getElementById(id);
const list=$('f-list'),fields=['f-species','f-from','f-to','f-municipality','f-zone'].map($);
const places=$('f-places'),first=$('f-first'),other=$('f-other'),listToggle=$('f-species-toggle'),panel=$('f-species-panel'),speciesList=$('f-species-list'),mapImage=$('f-map-image');
let data=null,activeId=null,cards=[],currentRows=new Map(),scrollFrame=0;
const scrollWrap=$('f-scroll-wrap'),spot=$('f-spotlight'),follow=$('f-follow'),mapContent=$('f-map-content');
let zoomKey='';
function followRow(row){
 const eligible=!!row&&row.positionApproved&&(row.yearFirst?first.checked:other.checked);
 const view=followView(eligible?row.publicMapPoint:null,follow.checked);
 const key=[view.scale,view.x,view.y].join(',');
 if(key!==zoomKey){mapContent.style.setProperty('--map-zoom',String(view.scale));mapContent.style.setProperty('--map-x',view.x+'%');mapContent.style.setProperty('--map-y',view.y+'%');mapContent.style.setProperty('--pin-counter-scale',String(view.markerScale));zoomKey=key;}
 $('f-zoom-note').textContent=follow.checked?(eligible&&view.scale>1?'Följer fyndet i fokus.':'Ingen visbar position i fokus – hela området visas.'):'Hela projektområdet visas.';
}
follow.addEventListener('change',()=>followRow(currentRows.get(activeId)));
function spotlightText(row){
  if(!row)return '';
  const visible=(row.yearFirst?first.checked:other.checked)&&row.positionApproved;
  return `${observationDescription(row)}. ${visible?'Markerat på kartan.':row.positionApproved?'Punkten är dold i valt kartlager.':'Position visas inte.'}`;
}
function activate(row,{fromScroll=false,setMap=true}={}){
  const id=row?.id??null;
  if(activeId===id&&fromScroll)return;
  activeId=id;
  for(const a of cards){const isActive=a.dataset.find===id;a.classList.toggle('is-spotlight',isActive);const b=a.querySelector('button');if(isActive)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');}
  if(setMap)map.setSpotlight(row,{fromScroll});
  $('f-detail').textContent=spotlightText(row);
  spot.classList.toggle('has-current',!!row);
  followRow(row);
}
function focusY(){const rect=list.getBoundingClientRect();return rect.top+list.clientHeight/2;}
function updateSpotlight(){scrollFrame=0;if(!cards.length||scrollWrap.hidden)return;const id=closestToSpotlight(cards.map(a=>{const r=a.getBoundingClientRect();return {id:a.dataset.find,top:r.top,bottom:r.bottom}}),focusY());if(id)activate(currentRows.get(id),{fromScroll:true});}
function queueSpotlight(){if(!scrollFrame)scrollFrame=requestAnimationFrame(updateSpotlight);}
function padList(){if(!cards.length||scrollWrap.hidden)return;const half=list.clientHeight/2;
  list.style.setProperty('--first-pad',`${Math.max(0,half-cards[0].offsetHeight/2)}px`);list.style.setProperty('--last-pad',`${Math.max(0,half-cards.at(-1).offsetHeight/2)}px`);
}
function centerRow(row){
  const a=cards.find(x=>x.dataset.find===row.id);if(!a)return;
  const rect=a.getBoundingClientRect();const top=list.scrollTop+(rect.top+rect.bottom)/2-focusY();
  list.scrollTop=Math.max(0,top);map.setSpotlight(row,{fromScroll:true});activate(row,{setMap:false});
}
list.addEventListener('scroll',queueSpotlight,{passive:true});
if(typeof ResizeObserver==='function'){const observer=new ResizeObserver(()=>{padList();if(activeId&&currentRows.has(activeId))centerRow(currentRows.get(activeId));});observer.observe(list);}else window.addEventListener('resize',()=>{padList();queueSpotlight()});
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
  if(row){centerRow(row);return;}
  const species=key?data?.rows.find(r=>r.taxonId===key):null;
  $('f-detail').textContent=species?`${species.name}. ${countLabel(map.pointsFor(key).length,'visbart fynd','visbara fynd')}.`:spotlightText(currentRows.get(activeId));
},{grouped:true});
const add=(tag,value,parent)=>{const e=document.createElement(tag);e.textContent=value;parent.append(e);return e;};
function renderPlaces(){
  mapImage.src=places.checked?mapImage.dataset.named:mapImage.dataset.unnamed;
  mapImage.alt=places.checked?'Topografisk karta med ortnamn, höjdkurvor, vägar och projektgräns.':'Samma projektområde med terräng, vägar och vatten, utan ortsnamn och besökspunkter.';
}
function apply(){
  if(!data)return;
  const [species,from,to,municipality,zone]=fields.map(x=>x.value);
  const rows=filterFinds(data.rows,{species,from,to,municipality,zone});
  const points=visiblePoints(rows,{first:first.checked,other:other.checked});
  const groups=groupSpecies(rows,points);
  const previous=activeId;map.clear();
  const latest=map.render(points);const localities=groupPublicPoints(points);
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
  list.replaceChildren();cards=[];currentRows=new Map(rows.map(r=>[r.id,r]));activeId=null;scrollWrap.hidden=!rows.length;
  const lead=add('div','',list);lead.className='find-scroll-spacer first';lead.setAttribute('aria-hidden','true');
  $('f-count').hidden=!rows.length;
  $('f-count').textContent=countLabel(rows.length,'fynd','fynd');$('f-count').setAttribute('aria-live','polite');$('f-empty').hidden=rows.length>0;
  $('f-empty').textContent=data.status==='not-imported'?'Inga publicerade fynd ännu.':data.rows.length?'Inga fynd i detta urval.':'Inga verifierade publika fynd för 2027.';
  $('f-map-status').textContent=latest?`${countLabel(points.length,'visbart fynd','visbara fynd')+' på '+countLabel(localities.length,'lokalpunkt','lokalpunkter')}. Senaste: ${observationDescription(latest)}.`:rows.length?'Inga synliga fynd i valda kartlager eller urvalet saknar visbara positioner.':'';
  for(const r of [...rows].reverse()){
    const a=add('article','',list);a.className='found-item';a.dataset.find=r.id;cards.push(a);
    const h=add('h3','',a),b=add('button',r.name,h);b.type='button';b.className='map-species-button found-select';map.bindButton(b,r.taxonId,r);
    b.addEventListener('focus',()=>{if(b.matches(':focus-visible'))centerRow(r);});
    add('p',formattedDate(r.date)+(r.municipality?' · '+r.municipality:'')+' · '+(r.yearFirst?'Årskryss':'Övrigt fynd'),a);
    if(r.locality)add('p',r.locality,a);
    if(!r.publicMapPoint)add('p','Position visas inte.',a);
  }
  const tail=add('div','',list);tail.className='find-scroll-spacer last';tail.setAttribute('aria-hidden','true');
  if(cards.length){padList();const row=currentRows.get(previous)??currentRows.get(cards[0].dataset.find);centerRow(row);}else activate(null);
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
