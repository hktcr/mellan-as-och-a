/** Only an explicitly complete, publication-approved personal checklist can supply a count. */
export const YEAR=2027, GOAL=170, BOUNDARY='MASA-2027-FYRA-V1.0';
const zone='Europe/Stockholm';
const keys=(d,k)=>d&&typeof d==='object'&&!Array.isArray(d)&&Object.keys(d).sort().join('|')===k.slice().sort().join('|');
const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(s)&&/Z$|[+-]\d{2}:\d{2}$/.test(s)&&Number.isFinite(Date.parse(s));
const localDay=now=>new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
export function yearProgress(doc,now=new Date()){
  const day=localDay(now);
  const unknown={state:day<'2027-01-01'?'prestart':'unverified',count:null,percent:null,species:[],verifiedAt:null};
  if(day<'2027-01-01')return unknown;
  if(!keys(doc,['year','goal','boundaryVersion','status','verifiedAt','species'])||doc.year!==YEAR||doc.goal!==GOAL||doc.boundaryVersion!==BOUNDARY||doc.status!=='verified'||!date(doc.verifiedAt)||Date.parse(doc.verifiedAt)>+now||!localDay(new Date(doc.verifiedAt)).startsWith('2027-')||!Array.isArray(doc.species))return unknown;
  const seen=new Set();
  for(const r of doc.species){
    if(!keys(r,['taxonId','name'])||typeof r.taxonId!=='string'||!/^[1-9]\d{0,19}$/.test(r.taxonId)||seen.has(r.taxonId)||typeof r.name!=='string'||!r.name.trim()||r.name.trim()!==r.name||r.name.length>100||/[\x00-\x1f\x7f]/.test(r.name))return unknown;
    seen.add(r.taxonId);
  }
  return {state:'verified',count:doc.species.length,percent:Math.round(doc.species.length*100/GOAL),species:doc.species,verifiedAt:doc.verifiedAt};
}
function mount(){
  const card=document.querySelector('.year-card');if(!card)return;
  const $=s=>card.querySelector('[data-year-'+s+']'),list=document.querySelector('[data-year-species]'),msg=document.querySelector('[data-year-list-message]');
  let lastKey='';
  function render(p){
    const key=JSON.stringify(p);if(key===lastKey)return;lastKey=key;
    const verified=p.state==='verified';
    const count=$('count'),track=$('track'),ticks=$('ticks');
    if(verified){
      count.replaceChildren(document.createTextNode(String(p.count)+' '));const small=document.createElement('small');small.textContent='av '+GOAL+' arter';count.append(small);
      track.setAttribute('aria-valuenow',String(Math.min(p.count,GOAL)));track.setAttribute('aria-valuetext',p.count+' av '+GOAL+' arter, '+p.percent+' procent');$('fill').style.width=Math.min(100,p.percent)+'%';
      $('percent').textContent=p.percent+' % av målet';
      $('status').textContent='Verifierad till och med '+new Intl.DateTimeFormat('sv-SE',{timeZone:zone,dateStyle:'medium',timeStyle:'short'}).format(new Date(p.verifiedAt))+'. Senare fynd kan tillkomma.';
    }else{
      count.textContent=p.state==='prestart'?'Ej startat':'Ej verifierad';
      track.removeAttribute('aria-valuenow');track.removeAttribute('aria-valuetext');$('fill').style.width='';
      $('percent').textContent='Mål: '+GOAL+' arter';
      $('status').textContent=p.state==='prestart'?'Projektåret börjar 1 januari 2027.':'Årslistans fullständighet är ännu inte verifierad. Antalet är okänt.';
    }
    track.hidden=!verified;ticks.hidden=!verified;
    if(list){
      list.replaceChildren();
      for(const r of p.species){const li=document.createElement('li');li.textContent=r.name;list.append(li);}
      list.hidden=!verified||!p.species.length;
    }
    if(msg){msg.hidden=verified&&p.species.length>0;msg.textContent=verified?'Inga årsarter i den verifierade listan vid kontrolltillfället.':p.state==='prestart'?'Projektåret börjar 1 januari 2027.':'Inga slutsatser om antalet arter kan dras innan årslistan verifierats.';}
  }
  let current=null,seq=0;render(yearProgress(null));
  async function refresh(){const n=++seq;try{const res=await fetch(new URL('./data/species.json',import.meta.url),{cache:'no-store',credentials:'same-origin'});if(!res.ok)throw Error('Årslista saknas');const data=await res.json();if(n!==seq)return;current=data;render(yearProgress(current));}catch{if(n!==seq)return;current=null;render(yearProgress(null));}}
  refresh();const timer=setInterval(()=>{if(!document.hidden)refresh();},60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});
}
if(typeof document!=='undefined')mount();
