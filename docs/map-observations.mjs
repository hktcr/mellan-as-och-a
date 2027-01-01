import {latestVisible,formattedDate,validPoint} from './observation-core.mjs';
const ns='http://www.w3.org/2000/svg';
function shape(tag, attrs={}) { const e=document.createElementNS(ns,tag); for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));return e; }
export function observationDescription(r){return `${r.name} · ${formattedDate(r.date)} · ${r.yearFirst?'Årskryss':'Övrigt fynd'}`;}
export function makeObservationMap(svg, onSelect, {interactive=true}={}) {
  let selected=null, hovered=null, focused=null, rows=[], pins=[];
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
  const buttons=new Set();
  function highlight(){
    const key=hovered??focused??selected;
    svg.classList.toggle('has-highlight',!!key);
    for(const {g,r} of pins){g.classList.toggle('is-highlighted',r.taxonId===key);if(interactive)g.setAttribute('aria-pressed',String(r.taxonId===selected));}
    for(const b of buttons){b.classList.toggle('is-highlighted',b.dataset.taxon===key);b.setAttribute('aria-pressed',String(b.dataset.taxon===selected));}
  }
  function select(key, row=null){selected=selected===key?null:key;hovered=focused=null;highlight();onSelect?.(selected,row);}
  function clear(){selected=hovered=focused=null;highlight();onSelect?.(null,null);}
  function bind(el,key,row=null){
    el.addEventListener('pointerenter',e=>{if(e.pointerType!=='touch'){hovered=key;highlight();}});
    el.addEventListener('pointerleave',()=>{if(hovered===key)hovered=null;highlight();});
    el.addEventListener('focus',()=>{if(el.matches(':focus-visible')){focused=key;hovered=null;highlight();}});
    el.addEventListener('blur',()=>{if(focused===key)focused=null;highlight();});
    el.addEventListener('click',()=>select(key,row));
    el.addEventListener('keydown',e=>{if(e.key==='Escape'){clear();e.preventDefault();}if(el.namespaceURI===ns&&(e.key==='Enter'||e.key===' ')){e.preventDefault();select(key,row);}});
  }
  function render(points){
    rows=points.filter(r=>validPoint(r.publicMapPoint));pins=[];hovered=focused=null;svg.replaceChildren();
    const newest=latestVisible(rows);const sorted=[...rows].sort((a,b)=>(a===newest)-(b===newest)||a.order-b.order);
    for(const r of sorted){const [x,y]=r.publicMapPoint;const g=shape('g',{class:`observation-pin ${r.yearFirst?'pin-first':'pin-other'}`,transform:`translate(${x} ${y})`,role:'button',tabindex:0,'aria-label':observationDescription(r),'aria-pressed':'false','data-taxon':r.taxonId,'data-find':r.id});
      if(interactive){const title=shape('title');title.textContent=observationDescription(r);g.append(title);}else{g.removeAttribute('role');g.removeAttribute('tabindex');g.removeAttribute('aria-pressed');g.removeAttribute('aria-label');g.setAttribute('aria-hidden','true');}
      if(interactive)g.append(shape('circle',{class:'pin-hit',r:65}));
      if(r===newest){g.classList.add('pin-latest');if(!motion.matches)g.append(shape('circle',{class:'pin-pulse',r:34,'aria-hidden':'true'}));g.append(shape('circle',{class:'pin-ring',r:31,'aria-hidden':'true'}));}
      const mark=r.yearFirst?shape('circle',{class:'pin-mark',r:20}):shape('path',{class:'pin-mark',d:'M0 -21 L21 0 L0 21 L-21 0Z'});g.append(mark,shape('circle',{class:'pin-focus',r:39,'aria-hidden':'true'}));
      if(interactive)bind(g,r.taxonId,r);svg.append(g);pins.push({g,r});
    }
    highlight();return newest;
  }
  motion.addEventListener('change',()=>{if(motion.matches)svg.querySelectorAll('.pin-pulse').forEach(e=>e.remove());});
  function resetButtons(){buttons.clear();hovered=focused=null;highlight();}
  function bindButton(b,key,row=null){b.dataset.taxon=key;buttons.add(b);bind(b,key,row);highlight();}
  return {render,bindButton,resetButtons,clear,selected:()=>selected,pointsFor:key=>rows.filter(r=>r.taxonId===key)};
}
