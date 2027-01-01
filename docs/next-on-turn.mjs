/** Snapshot only; never guesses candidates, records publication history, or imports observations in the browser. */
import {validatePublicFinds} from './observation-core.mjs';
export const PROJECT_YEAR=2027;
const boundary='MASA-2027-FYRA-V1.0';
const reasons=new Set(['history-incomplete','crosses-not-verified','history-not-imported','history-insufficient','wrong-year','ok','history-partial','source-use-unverified']);
const states=new Set(['not-imported','limited','ready','wrong-year']);
const area={as:'Historiskt främst Söderåsen',a:'Historiskt främst Rönneådalen och mellanzonen',both:'Historiskt stöd i båda delområdena'};
const dayUTC=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const timestamp=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(s)&&/Z$|[+-]\d{2}:\d{2}$/.test(s)&&Number.isFinite(Date.parse(s));
const equalKeys=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===k.slice().sort().join('|');
const taxon=s=>typeof s==='string'&&/^[1-9]\d{0,19}$/.test(s);
const name=s=>typeof s==='string'&&s.trim()===s&&s.length>=1&&s.length<=100&&!/[\x00-\x1f\x7f]/.test(s);
const nn=x=>Number.isSafeInteger(x)&&x>=0;
export function stockholmDay(now=new Date()) {
  const parts=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  return ['year','month','day'].map(k=>parts.find(x=>x.type===k).value).join('-');
}
export function validateSnapshot(s) {
  if(!equalKeys(s,['schemaVersion','year','boundaryVersion','status','reason','generatedAt','day','endDay','validUntil','coverage','candidates','hits','hitHours'])||s.schemaVersion!==3||s.year!==PROJECT_YEAR||s.boundaryVersion!==boundary||!states.has(s.status)||!reasons.has(s.reason)||!Number.isInteger(s.hitHours)||s.hitHours<1||s.hitHours>336)throw Error('Ogiltigt tipsunderlag');
  const v=s.coverage;
  if(v!==null&&(!equalKeys(v,['complete','completeYears','completedBatches','pendingBatches','acceptedRecords'])||typeof v.complete!=='boolean'||!Array.isArray(v.completeYears)||v.completeYears.some((y,i)=>!Number.isInteger(y)||y<1||y>=PROJECT_YEAR||(i&&y<=v.completeYears[i-1]))||!['completedBatches','pendingBatches','acceptedRecords'].every(k=>nn(v[k]))||(s.status==='ready'&&(!v.complete||s.reason!=='ok'||v.pendingBatches||v.completeYears.length<5))||(v.complete&&v.pendingBatches)))throw Error('Ogiltig källtäckning');
  if((s.status==='ready'||['ok','history-partial'].includes(s.reason))&&v===null)throw Error('Källtäckning saknas');
  if(s.reason==='source-use-unverified'&&v!==null)throw Error('Källvillkor ej klarlagda');
  if((s.generatedAt!==null&&!timestamp(s.generatedAt))||(s.day!==null&&!dayUTC(s.day))||(s.endDay!==null&&!dayUTC(s.endDay))||(s.endDay&&(!s.day||s.endDay<s.day))||!Array.isArray(s.candidates)||s.candidates.length>3||!Array.isArray(s.hits))throw Error('Ogiltig snapshot');
  const generated=s.generatedAt?Date.parse(s.generatedAt):null,until=s.validUntil?Date.parse(s.validUntil):null;
  if((s.validUntil!==null&&!timestamp(s.validUntil))||(generated!==null&&s.day!==stockholmDay(new Date(generated)))||(until!==null&&(!generated||until<=generated||until-generated>21600000)))throw Error('Ogiltig giltighetstid');
  if(s.day?.startsWith('2027-')){const end=new Date(Date.parse(s.day+'T00:00:00Z')+29*86400000).toISOString().slice(0,10);if(s.endDay!==(end.startsWith('2028-')?'2027-12-31':end))throw Error('Ogiltigt prognosfönster');}
  if(until!==null&&stockholmDay(new Date(until-1))!==s.day)throw Error('Giltighet passerar dygnsgräns');
  if(['ok','history-partial'].includes(s.reason)&&!until)throw Error('Giltighetstid saknas');
  if(s.reason==='history-partial'&&(v.complete||s.status!=='limited'))throw Error('Felaktigt begränsat läge');
  if((s.candidates.length||s.hits.length)&&(!generated||!until||!['ok','history-partial'].includes(s.reason)))throw Error('Data utan verifierat underlag');
  if((s.status==='not-imported'||s.status==='wrong-year')&&(s.candidates.length||s.hits.length))throw Error('Tomt läge innehåller data');
  const seen=new Set();
  const validID=(r)=>taxon(r.taxonId)&&name(r.name)&&!seen.has(r.taxonId);
  for(const c of s.candidates) {
    if(!equalKeys(c,['taxonId','name','score','areaHint'])||!validID(c)||!Number.isSafeInteger(c.score)||c.score<=0||!(c.areaHint===null||Object.hasOwn(area,c.areaHint))||(!v?.complete&&c.areaHint!==null)||!s.generatedAt||!s.day)throw Error('Ogiltig kandidat');
    seen.add(c.taxonId);
  }
  for(const h of s.hits) {
    if(!equalKeys(h,['taxonId','name','recognizedAt','expiresAt'])||!validID(h)||((h.recognizedAt===null)!==(h.expiresAt===null))||(h.recognizedAt!==null&&(!timestamp(h.recognizedAt)||!timestamp(h.expiresAt)||Date.parse(h.recognizedAt)>generated||Date.parse(h.expiresAt)<=generated||Date.parse(h.expiresAt)-Date.parse(h.recognizedAt)<3600000||Date.parse(h.expiresAt)-Date.parse(h.recognizedAt)>336*3600000)))throw Error('Ogiltig träff');
    seen.add(h.taxonId);
  }
  return s;
}
export function visibleSnapshot(s,now=new Date()){
  s=validateSnapshot(s);const today=stockholmDay(now);
  if(!today.startsWith(String(PROJECT_YEAR)))return {candidates:[],hits:[],message:'Årsprojektet gäller 2027.'};
  if(s.reason==='crosses-not-verified')return {candidates:[],hits:[],message:'Årets fullständiga artlista är inte verifierad för säker visning ännu. Inga tips visas.'};
  if(s.reason==='source-use-unverified')return {candidates:[],hits:[],message:'Källans användningsvillkor behöver klarläggas innan tips visas.'};
  // Never silently present yesterday's ranking as current. All data require the verified current checklist; hits also have their own expiration.
  const hits=s.hits.filter(h=>h.recognizedAt===null||(Date.parse(h.recognizedAt)<=+now&&+now<Date.parse(h.expiresAt)));
  if(s.generatedAt&&Date.parse(s.generatedAt)>+now)return {candidates:[],hits:[],message:'Tipsunderlaget har en framtida tidsstämpel.'};
  if(s.day&&s.day!==today)return {candidates:[],hits:[],message:'Dagsaktuella tips behöver räknas om. Senast beräknat '+s.day+'.'};
  if(s.validUntil&&+now>=Date.parse(s.validUntil))return {candidates:[],hits:[],message:'Årslistan behöver återverifieras. Inga aktuella tips visas.'};
  let message;
  if(s.reason==='history-insufficient'||s.reason==='history-not-imported'||s.reason==='history-incomplete')message='Historiskt underlag räcker ännu inte. Inga tips visas.';
  else if(s.reason==='wrong-year')message='Årsprojektet gäller 2027.';
  else if(!s.candidates.length)message='Inga kvarvarande arter har tillräckligt historiskt stöd i perioden.';
  else message=(s.status==='limited'?'Begränsat historiskt underlag. ':'')+'Period: '+s.day+' – '+s.endDay+'. Relativa poäng, inte sannolikheter.';
  return {candidates:s.candidates,hits,message};
}
export function reconcileCandidates(s,doc){
  const {rows}=validatePublicFinds(doc),crossed=new Set(rows.map(r=>r.taxonId));
  if(s.candidates.some(c=>crossed.has(c.taxonId)))throw Error('Tips och publika fynd motsäger varandra');
  return s;
}
function mount(){
  const $=id=>document.getElementById(id),list=$('next-candidates'),hits=$('next-hits'),status=$('next-status'),source=$('next-source');if(!list||!hits||!status)return;
  const append=(parent,tag,text,className)=>{const e=document.createElement(tag);if(className)e.className=className;e.textContent=text;parent.append(e);return e;};
  let snapshot=null,lastRendered='',requestId=0;
  function render(){
    if(!snapshot)return;
    const visible=visibleSnapshot(snapshot),key=JSON.stringify([visible,snapshot.coverage]);
    if(key===lastRendered)return;lastRendered=key;
    list.replaceChildren();hits.replaceChildren();
    for(const h of visible.hits)append(hits,'p','✓ Träff: '+h.name+' blev ett verifierat årskryss.','next-hit');
    for(const c of visible.candidates){
      const li=append(list,'li',''),info=append(li,'div','');append(info,'span',c.name,'next-name');
      if(c.areaHint)append(info,'span',area[c.areaHint],'next-zone');
      append(li,'span',c.score+' p','next-score');
    }
    status.textContent=visible.message;
    const old=source?.querySelector('span[data-coverage]');if(old)old.remove();
    if(source&&snapshot.coverage){
      const v=snapshot.coverage,years=v.completeYears;
      const summary=append(source,'span', ' '+(years.length?years.length+' hela kalenderår täckta ('+years[0]+'–'+years.at(-1)+'). ':'Ingen verifierad helårstäckning ännu. ')+v.acceptedRecords+' godkända historiska rapporter; '+(v.complete?'alla planerade delintervall slutförda.':v.pendingBatches+' delintervall återstår eller behöver kontrolleras.'),'next-coverage');
      summary.dataset.coverage='true';
    }
  }
  async function refresh(){
    const id=++requestId,q='?v='+Math.floor(Date.now()/60000);
    try{const r=await fetch('./data/next.json'+q,{cache:'no-store',credentials:'same-origin'});if(!r.ok)throw Error('HTTP');const next=validateSnapshot(await r.json());
      if(next.candidates.length||next.hits.length){const f=await fetch('./data/finds.json'+q,{cache:'no-store',credentials:'same-origin'});if(!f.ok)throw Error('HTTP');reconcileCandidates(next,await f.json());}
      if(id!==requestId)return;snapshot=next;render();}
    catch{if(id!==requestId)return;snapshot=null;lastRendered='';list.replaceChildren();hits.replaceChildren();source?.querySelector('span[data-coverage]')?.remove();status.textContent='Tipsunderlaget kunde inte läsas eller godkändes inte. Inga tips visas.';}
  }
  refresh();const timer=setInterval(()=>{if(document.hidden)return;render();refresh();},60000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
  window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});
}
if(typeof document!=='undefined')mount();
