import {latestVisible,formattedDate,validPoint} from './observation-core.mjs';
import {targetFor,matchesTarget,sameTarget} from './spotlight-core.mjs';
const ns='http://www.w3.org/2000/svg';
function shape(tag, attrs={}) { const e=document.createElementNS(ns,tag); for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));return e; }
export function observationDescription(r){return `${r.name} · ${formattedDate(r.date)} · ${r.yearFirst?'Årskryss':'Övrigt fynd'}`;}
export function makeObservationMap(svg, onSelect, {interactive=true}={}) {
  let selected=null, hovered=null, focused=null, spotlight=null, rows=[], pins=[], recent=new Set();
  const buttons=new Set();
  function highlight(){
    const committed=selected??spotlight;
    const key=hovered??focused??committed;
    const anyVisible=pins.some(({r})=>matchesTarget(r,key)||matchesTarget(r,committed));
    svg.classList.toggle('has-highlight',anyVisible);
    for(const {g,r} of pins){
      const active=matchesTarget(r,key);
      g.classList.toggle('is-highlighted',active||matchesTarget(r,committed));
      // Hover/focus may emphasize an art, but only the actual selected or spotlighted find pulses.
      g.classList.toggle('pin-pulsing',interactive?matchesTarget(r,committed):recent.has(r.id));
      if(interactive)g.setAttribute('aria-pressed',String(matchesTarget(r,selected??spotlight)));
    }
    for(const {b,target} of buttons){
      const match=!!key&&target.taxonId===key.taxonId&&(target.findId===null||target.findId===key.findId);
      b.classList.toggle('is-highlighted',match);
      b.setAttribute('aria-pressed',String(sameTarget(target,selected??spotlight)));
    }
  }
  function select(key,row=null){
    const target=targetFor(key,row);
    selected=sameTarget(selected,target)?null:target;
    hovered=focused=null;
    if(row)spotlight=target;
    highlight();onSelect?.(selected?.taxonId??null,row);
  }
  function clear(){selected=hovered=focused=spotlight=null;highlight();onSelect?.(null,null);}
  function setSpotlight(row,{fromScroll=false}={}){
    const target=row?targetFor(row.taxonId,row):null;
    if(fromScroll&&!sameTarget(target,spotlight)){selected=hovered=focused=null;}
    spotlight=target;highlight();
  }
  function bind(el,key,row=null,{hover=true}={}){
    const target=targetFor(key,row);
    if(hover){
      el.addEventListener('pointerenter',e=>{if(e.pointerType!=='touch'){hovered=target;highlight();}});
      el.addEventListener('pointerleave',()=>{if(sameTarget(hovered,target))hovered=null;highlight();});
    }
    el.addEventListener('focus',()=>{if(el.matches(':focus-visible')){focused=target;hovered=null;highlight();}});
    el.addEventListener('blur',()=>{if(sameTarget(focused,target))focused=null;highlight();});
    el.addEventListener('click',()=>select(key,row));
    el.addEventListener('keydown',e=>{if(e.key==='Escape'){selected=hovered=focused=null;highlight();onSelect?.(null,null);e.preventDefault();}if(el.namespaceURI===ns&&(e.key==='Enter'||e.key===' ')){e.preventDefault();select(key,row);}});
  }
  function render(points,{recentIds=new Set()}={}){
    rows=points.filter(r=>validPoint(r.publicMapPoint));recent=recentIds;pins=[];hovered=focused=null;svg.replaceChildren();
    const newest=latestVisible(rows);
    // Recent pins are painted last so they are not covered by older pins at a shared locale.
    const sorted=[...rows].sort((a,b)=>Number(recent.has(a.id))-Number(recent.has(b.id))||a.order-b.order);
    for(const r of sorted){const [x,y]=r.publicMapPoint;const g=shape('g',{class:`observation-pin ${r.yearFirst?'pin-first':'pin-other'}`,transform:`translate(${x} ${y})`,role:'button',tabindex:0,'aria-label':observationDescription(r),'aria-pressed':'false','data-taxon':r.taxonId,'data-find':r.id});
      if(interactive){const title=shape('title');title.textContent=observationDescription(r);g.append(title);}else{g.removeAttribute('role');g.removeAttribute('tabindex');g.removeAttribute('aria-pressed');g.removeAttribute('aria-label');g.setAttribute('aria-hidden','true');}
      if(interactive)g.append(shape('circle',{class:'pin-hit',r:65}));
      // Same 1.5 s expanding red ring as last year's map; a still outline survives reduced motion.
      g.append(shape('circle',{class:'pin-pulse',r:32,'aria-hidden':'true'}),shape('circle',{class:'pin-ring',r:31,'aria-hidden':'true'}));
      g.append(shape('circle',{class:'pin-mark',r:20}),shape('circle',{class:'pin-focus',r:39,'aria-hidden':'true'}));
      if(interactive)bind(g,r.taxonId,r);svg.append(g);pins.push({g,r});
    }
    highlight();return newest;
  }
  function resetButtons(){buttons.clear();hovered=focused=null;highlight();}
  function bindButton(b,key,row=null){b.dataset.taxon=key;if(row)b.dataset.find=row.id;buttons.add({b,target:targetFor(key,row)});bind(b,key,row,{hover:!row});highlight();}
  return {render,bindButton,resetButtons,clear,setSpotlight,selected:()=>selected?.taxonId??null,pointsFor:key=>rows.filter(r=>r.taxonId===key)};
}
