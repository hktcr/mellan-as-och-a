import {register,match} from './register-core.mjs';
const $=id=>document.getElementById(id),q=$('h-search'),filter=$('h-filter'),body=$('h-table').tBodies[0];
const rows=new Map([...body.rows].map(row=>[row.dataset.id,row]));
const baseline=new Set(rows.keys());
let state=register(null,null,null),busy=false;
function apply(){
 const term=q.value.trim().toLocaleLowerCase('sv'),k=filter.value;
 let n=0;
 for(const [id,row] of rows){
  const name=row.cells[0].textContent+' '+row.cells[1].textContent;
  row.hidden=!(name.toLocaleLowerCase('sv').includes(term)&&match(k,id,row.dataset.year,state));
  if(!row.hidden)n++;
 }
 $('h-count').textContent=' · '+n+(n===1?' art':' arter');
}
function mark(cell,yes,known,label){
 cell.textContent=yes?'✓':'';
 cell.setAttribute('aria-label',yes?label:known?'Ingen markering':'Okänt');
 cell.title=cell.getAttribute('aria-label');
}
function paint(){
 const s=state;
 for(const [id,row] of rows)if(!baseline.has(id)){row.remove();rows.delete(id)}
 for(const [id,name] of [...s.own,...s.other]){
  if(rows.has(id))continue;
  const tr=document.createElement('tr');tr.dataset.id=id;tr.dataset.year='new';
  for(let i=0;i<5;i++)tr.insertCell();
  tr.cells[0].textContent=name;
  const next=[...body.rows].find(x=>x.cells[0].textContent.localeCompare(name,'sv')>0);
  body.insertBefore(tr,next||null);rows.set(id,tr);
 }
 for(const [id,row] of rows){
  mark(row.cells[3],s.own.has(id),s.full,'Årskryss i mitt projekt');
  mark(row.cells[4],s.other.has(id),s.known,'Annan rapportör');
 }
 const enabled={own:s.full||s.individual,other:s.known,both:s.known&&(s.full||s.individual),missing:s.known&&s.full};
 for(const o of filter.options)o.disabled=enabled[o.value]===false;
 if(enabled[filter.value]===false)filter.value='all';
 $('h-status').textContent=['Mitt projekt · '+(s.ownAt|| (s.individual?'bekräftade kryss':'inväntar underlag')),'Andra · '+(s.otherAt||'inväntar underlag')].join('   /   ');
 apply();
}
async function read(file){
 try{const r=await fetch('../data/'+file+'.json',{cache:'no-store',credentials:'same-origin'});if(r.ok)return await r.json()}catch{}
 return null;
}
async function refresh(){
 if(busy)return;busy=true;
 try{state=register(...await Promise.all(['species','finds','other-reporters'].map(read)));paint()}finally{busy=false}
}
q.oninput=filter.onchange=apply;
$('h-reset').onclick=()=>{q.value='';filter.value='all';apply()};
paint();refresh();
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
setInterval(()=>{if(!document.hidden)refresh()},300000);
