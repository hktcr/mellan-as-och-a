import {latestVisible,formattedDate,validPoint} from './observation-core.mjs';
import {targetFor,matchesTarget,sameTarget} from './spotlight-core.mjs';
import {groupPublicPoints,pinRadius} from './locality-map-core.mjs';
const ns='http://www.w3.org/2000/svg';
function shape(tag, attrs={}) { const e=document.createElementNS(ns,tag); for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));return e; }
export function observationDescription(r){return `${r.name} · ${formattedDate(r.date)} · ${r.yearFirst?'Årskryss':'Övrigt fynd'}`;}
export function makeObservationMap(svg, onSelect, {interactive=true,grouped=false}={}) {
  let selected=null, hovered=null, focused=null, spotlight=null, rows=[], pins=[], recent=new Set();
  const buttons=new Set();
  const matching=(pin,target)=>pin.rows.some(r=>matchesTarget(r,target));
  const activeRow=(pin,target)=>pin.rows.find(r=>matchesTarget(r,target))??pin.rows.at(-1);
  function highlight(){
    const committed=selected??spotlight;
    const key=hovered??focused??committed;
    const anyVisible=pins.some(p=>matching(p,key)||matching(p,committed));
    svg.classList.toggle('has-highlight',anyVisible);
    for(const pin of pins){
      const {g}=pin;const active=matching(pin,key);
      g.classList.toggle('is-highlighted',active||matching(pin,committed));
      // Hover/focus may emphasize an art, but only the actual selected or spotlighted find pulses.
      g.classList.toggle('pin-pulsing',interactive?matching(pin,committed):pin.rows.some(r=>recent.has(r.id)));
      if(interactive){g.setAttribute('aria-pressed',String(matching(pin,committed)));if(grouped){const r=activeRow(pin,committed);g.setAttribute('data-find',r.id);g.setAttribute('data-taxon',r.taxonId);}}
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
    const getRow=()=>typeof row==='function'?row():row;const getTarget=()=>targetFor(getRow()?.taxonId??key,getRow());
    let pointerTarget=null,focusTarget=null;
    if(hover){
      el.addEventListener('pointerenter',e=>{if(e.pointerType!=='touch'){pointerTarget=getTarget();hovered=pointerTarget;highlight();}});
      el.addEventListener('pointerleave',()=>{if(sameTarget(hovered,pointerTarget))hovered=null;highlight();});
    }
    el.addEventListener('focus',()=>{if(el.matches(':focus-visible')){focusTarget=getTarget();focused=focusTarget;hovered=null;highlight();}});
    el.addEventListener('blur',()=>{if(sameTarget(focused,focusTarget))focused=null;highlight();});
    el.addEventListener('click',()=>{const r=getRow();select(r?.taxonId??key,r);});
    el.addEventListener('keydown',e=>{if(e.key==='Escape'){selected=hovered=focused=null;highlight();onSelect?.(null,null);e.preventDefault();}if(el.namespaceURI===ns&&(e.key==='Enter'||e.key===' ')){e.preventDefault();const r=getRow();select(r?.taxonId??key,r);}});
  }
  function render(points,{recentIds=new Set()}={}){
    rows=points.filter(r=>validPoint(r.publicMapPoint));recent=recentIds;pins=[];hovered=focused=null;svg.replaceChildren();
    const newest=latestVisible(rows);
    // Recent pins are painted last so they are not covered by older pins at a shared locale.
    const sorted=[...rows].sort((a,b)=>Number(recent.has(a.id))-Number(recent.has(b.id))||a.order-b.order);
    const groups=grouped?groupPublicPoints(sorted):sorted.map(r=>({point:r.publicMapPoint,rows:[r]}));
    for(const group of groups){
      const r=group.rows.at(-1),[x,y]=group.point,count=group.rows.length,radius=grouped?pinRadius(count):20;
      const description=count===1?observationDescription(r):`${r.locality??'Gemensam lokalmarkering'} · ${count} fynd · ${[...new Set(group.rows.map(q=>q.name))].join(', ')}`;
      const g=shape('g',{class:`observation-pin ${r.yearFirst?'pin-first':'pin-other'}`,transform:`translate(${x} ${y})`,role:'button',tabindex:0,'aria-label':description,'aria-pressed':'false','data-taxon':r.taxonId,'data-find':r.id,'data-count':count});
      if(interactive){const title=shape('title');title.textContent=description;g.append(title);}else{g.removeAttribute('role');g.removeAttribute('tabindex');g.removeAttribute('aria-pressed');g.removeAttribute('aria-label');g.setAttribute('aria-hidden','true');}
      const content=grouped?shape('g',{class:'pin-size'}):g;
      if(interactive)content.append(shape('circle',{class:'pin-hit',r:Math.max(58,radius+14)}));
      content.append(shape('circle',{class:'pin-pulse',r:radius+12,'aria-hidden':'true'}),shape('circle',{class:'pin-ring',r:radius+11,'aria-hidden':'true'}));
      content.append(shape('circle',{class:'pin-mark',r:radius}),shape('circle',{class:'pin-focus',r:radius+19,'aria-hidden':'true'}));
      if(grouped)g.append(content);
      const pin={g,rows:group.rows};
      if(interactive)bind(g,r.taxonId,grouped?()=>activeRow(pin,selected??spotlight):r);svg.append(g);pins.push(pin);
    }
    highlight();return newest;
  }
  function resetButtons(){buttons.clear();hovered=focused=null;highlight();}
  function bindButton(b,key,row=null){b.dataset.taxon=key;if(row)b.dataset.find=row.id;buttons.add({b,target:targetFor(key,row)});bind(b,key,row,{hover:!row});highlight();}
  return {render,bindButton,resetButtons,clear,setSpotlight,selected:()=>selected?.taxonId??null,pointsFor:key=>rows.filter(r=>r.taxonId===key)};
}
