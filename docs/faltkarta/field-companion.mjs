import {yearProgress} from '../year-card.mjs';
import {validateSnapshot,visibleSnapshot,reconcileCandidates,stockholmDay} from '../next-on-turn.mjs';
import {validatePublicFinds} from '../observation-core.mjs';
import {validateHistoricalAggregates,bandLabels,areaLabels} from './aggregate-view.mjs';
import {dateSV,timeSV,newId,addOrReplace,immutablePlace,describePlace,describeDraftPosition,backupObject,parseBackup,mergeBackup,exportCSV,directObservationPlace,putObservation} from './field-core.mjs';
import {openLocal,readLocal,mutateLocal} from './field-store.mjs';
const $=id=>document.getElementById(id);
const add=(parent,tag,text,className)=>{const e=document.createElement(tag);if(className)e.className=className;if(text!==undefined)e.textContent=text;parent.append(e);return e;};
const button=(parent,text,fn)=>{const b=add(parent,'button',text,'secondary-btn');b.type='button';b.onclick=fn;return b;};
const option=(select,value,text)=>{const e=add(select,'option',text);e.value=value;return e;};
const formatDate=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',dateStyle:'medium',timeStyle:'short'}).format(new Date(t));
const message=e=>e instanceof Error?e.message:String(e);
function download(name,type,content){
  const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function publicJSON(name){return fetch(new URL('../data/'+name+'.json',import.meta.url),{cache:'no-store',credentials:'same-origin'}).then(async r=>{if(!r.ok||r.redirected||!/json/i.test(r.headers.get('content-type')||''))throw Error('Publikt underlag saknas');return {body:await r.json(),cached:r.headers.get('X-Masa-Offline')==='1'};});}
export function historicalRows(doc){
 if(!Array.isArray(doc)||doc.length>10000)throw Error('Historiskt register saknas');
 const ids=new Set();
 for(const r of doc){if(!r||typeof r!=='object'||!Object.keys(r).every(k=>['name','latin','taxonId','in2026','strong','portrait'].includes(k))||typeof r.name!=='string'||!r.name.trim()||r.name.length>120||typeof r.latin!=='string'||r.latin.length>150||typeof r.taxonId!=='string'||!/^\d{1,20}$/.test(r.taxonId)||ids.has(r.taxonId)||typeof r.strong!=='boolean'||typeof r.in2026!=='boolean')throw Error('Historikens format är okänt');ids.add(r.taxonId);}
 return doc;
}
// Bound the legacy aggregate to its traced original bytes; this is NOT a geographic verification.
export const LEGACY_HISTORY_SHA='2ed5cf5288cde1936180d44c8b6e67699f95c2ea267627cdbbf83ac5cac74361';
export async function verifyLegacyHistory(bytes,manifest){
 const expected={schemaVersion:1,status:'documented-unverified',historySHA256:LEGACY_HISTORY_SHA,boundaryVersion:'MASA-2027-FYRA-V1.0',currentBoundarySHA256:'a9097fc647d61d6dae55242d8b055d3e0068d44aea108de349939061c7824847',originalGeometryHashVerified:false,originalRequestAndBatchReceiptsVerified:false,rows:243,marked2026:175,reportedStrong:234};
 if(!manifest||Object.entries(expected).some(([k,v])=>manifest[k]!==v))throw Error('Äldre uttag har inte den dokumenterade källidentiteten.');
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
 if(hash!==LEGACY_HISTORY_SHA)throw Error('Äldre artunderlag har ändrats; ny granskning krävs.');
 const rows=historicalRows(JSON.parse(new TextDecoder().decode(bytes)));
 if(rows.length!==243||rows.filter(r=>r.in2026).length!==175||rows.filter(r=>r.strong).length!==234)throw Error('Äldre uttags räkningar stämmer inte.');
 return rows;
}
async function loadLegacyHistory(){
 const [r,m]=await Promise.all([fetch(new URL('../data/history.json',import.meta.url),{credentials:'same-origin'}),fetch(new URL('./history-provenance.json',import.meta.url),{credentials:'same-origin'})]);
 if(!r.ok||!m.ok||r.redirected||m.redirected||![/json/i.test(r.headers.get('content-type')||''),/json/i.test(m.headers.get('content-type')||'')].every(Boolean))throw Error('Källidentitet saknas');
 return verifyLegacyHistory(await r.arrayBuffer(),await m.json());
}
// Pure gating testable without a browser. Local observations are never inputs.
export function publicPresentation({year,next,finds,now=new Date(),online=true}){
 const p=yearProgress(year?.body,now);
 let v={candidates:[],hits:[],message:'Tips-/fyndunderlag saknas. Inga tips visas.'};
 if(!next||!finds)return {progress:p,...v};
 try{
  const s=validateSnapshot(next.body),f=validatePublicFinds(finds.body),visible=visibleSnapshot(s,now);
  if(next.cached||finds.cached||year?.cached||!online)return {progress:p,...v,message:'Offline eller cache – inga dagsaktuella tips visas.'};
  if(!visible.candidates.length&&!visible.hits.length)return {progress:p,...visible};
  if(p.state!=='verified'||+now-Date.parse(p.verifiedAt)>21600000||stockholmDay(new Date(p.verifiedAt))!==stockholmDay(now))throw Error('Årslista saknas eller är för gammal');
  reconcileCandidates(s,finds.body);const ids=new Set(p.species.map(r=>r.taxonId));if(f.rows.some(r=>!ids.has(r.taxonId))||visible.candidates.some(c=>ids.has(c.taxonId))||visible.hits.some(h=>!ids.has(h.taxonId)))throw Error('Publika underlag stämmer inte överens');
  return {progress:p,...visible};
 }catch{return {progress:p,...v,message:'Tipsunderlaget är inte verifierat eller motsäger årslistan. Inga tips visas.'};}
}
export function mountCompanion(map){
 let db=null,data=null,busy=false,dayId='',dayEdit=null,obsEdit=null,placeEdit=null,draft=null,picking=false,pickTarget=null,obsDirect=null,obsDirectPending=false,obsDirectToken=0,obsPrevious='',history=[],historyReady=false,historyLimit=20,seq=0;
 const localStatus=(s,error=false)=>{$('localStatus').textContent=s;$('localStatus').dataset.error=String(error);};
 const backupStatus=(s,error=false)=>{$('backupStatus').textContent=s;$('backupStatus').dataset.error=String(error);};
 const findDay=()=>data?.days.find(d=>d.id===dayId);
 const today=()=>dateSV().startsWith('2027-')?dateSV():'2027-01-01';
 $('dayDate').value=today();$('obsTime').value=timeSV();
 function controls(){
  const can=!!data&&!busy;
  $('dayFields').disabled=!can;$('placeFields').disabled=!can;$('obsFields').disabled=!can||!findDay();
  $('savePlace').disabled=!can||!draft;$('obsGPS').disabled=!can||!findDay()||obsDirectPending;$('obsMapPick').disabled=!can||!findDay()||obsDirectPending;$('saveObs').disabled=!can||!findDay()||obsDirectPending;$('editDay').disabled=!can||!findDay();
  $('backup').disabled=!can;$('restore').disabled=!can;$('csvFields').disabled=!can;$('reloadLocal').disabled=busy;
 }
 function fillPlaces(preserve=true){
  const select=$('obsPlace'),value=preserve?select.value:'';
  select.replaceChildren();option(select,'','Ingen plats vald');
  const edited=data?.observations.find(o=>o.id===obsEdit);
  if(edited?.place)option(select,'@saved','Behåll platsen i observationen ('+edited.place.name+')');
  if(obsDirect)option(select,'@direct','Ny kopplad position (lokalt utkast)');
  for(const p of data?.places||[])option(select,p.id,p.name);
  if([...select.options].some(o=>o.value===value))select.value=value;
 }
 function clearObs(){
  clearObsDirect(false);obsEdit=null;$('obsForm').reset();$('obsTime').value=timeSV();$('obsLegend').textContent='Ny observation';
  $('saveObs').textContent='Spara observation lokalt';$('cancelObs').hidden=true;fillPlaces(false);
 }
 function clearDay(){dayEdit=null;$('dayName').value='';$('dayDate').value=today();$('saveDay').textContent='Skapa fältdag';$('cancelDay').hidden=true;}
 function setPickMode(flag,target='place'){picking=flag;pickTarget=flag?target:null;map.pickMode(flag);}
 function obsLinkStatus(text,error=false){const e=$('obsLinkStatus');if(e.textContent!==text)e.textContent=text;e.dataset.error=String(error);}
 function clearObsDirect(restoreSelection=true){
  const old=$('obsPlace').value;obsDirectToken++;if(obsDirectPending)map.cancelGPS();obsDirectPending=false;obsDirect=null;
  if(pickTarget==='observation')setPickMode(false);
  $('obsLocationPanel').hidden=true;$('obsFixAge').hidden=true;$('cancelObsLocation').hidden=true;$('obsLocationName').value='';$('obsReusePlace').checked=true;
  obsLinkStatus('Ingen ny position kopplad. Du kan också välja en sparad plats ovan.');
  if(restoreSelection){fillPlaces();if(old==='@direct'&&[...$('obsPlace').options].some(o=>o.value===obsPrevious))$('obsPlace').value=obsPrevious;}
  obsPrevious='';controls();
 }
 function showObsDirect(position){
  if($('obsPlace').value!=='@direct'&&!obsDirect)obsPrevious=$('obsPlace').value;
  obsDirect={id:obsDirect?.id||newId(),position};$('obsLocationPanel').hidden=false;$('cancelObsLocation').hidden=false;
  fillPlaces();$('obsPlace').value='@direct';map.showPlace(position);renderObsLink();controls();
 }
 function renderObsLink(){
  if(!obsDirect||obsDirectPending)return;
  const p=obsDirect.position,chosen=$('obsPlace').value==='@direct';
  if(p.kind==='gps'){
   const age=Math.max(0,Math.floor((Date.now()-p.capturedAt)/1000)),stale=Date.now()-p.capturedAt>60000||Date.now()-p.capturedAt< -10000;
   $('obsFixAge').hidden=false;$('obsFixAge').textContent='Fixens ålder: '+age+' s.';
   obsLinkStatus((chosen?'Kopplas när du sparar: ':'Inte valt: ')+describeDraftPosition(p,map.zones()),stale);
  }else{$('obsFixAge').hidden=true;obsLinkStatus((chosen?'Kopplas när du sparar: ':'Inte valt: ')+describeDraftPosition(p,map.zones()));}
 }
 $('obsPlace').onchange=renderObsLink;
 setInterval(renderObsLink,1000);
 $('obsGPS').onclick=async()=>{
  if(!findDay()||obsDirectPending)return;
  if(obsDirect){const name=$('obsLocationName').value,reuse=$('obsReusePlace').checked;clearObsDirect();$('obsLocationName').value=name;$('obsReusePlace').checked=reuse;map.showPlace(null);}
  const token=++obsDirectToken;obsDirectPending=true;$('cancelObsLocation').hidden=false;controls();obsLinkStatus('Hämtar en ny GPS-fix på din begäran…');
  try{const position=await map.requestGPS();if(token!==obsDirectToken)return;obsDirectPending=false;showObsDirect(position);$('obsLocationName').focus();}
  catch(e){if(token!==obsDirectToken)return;obsDirectPending=false;obsLinkStatus(message(e)+' Ingen ny GPS-position kopplad; tidigare sparat platsval är oförändrat.',true);if(!obsDirect)$('cancelObsLocation').hidden=true;}
  finally{if(token===obsDirectToken)controls();}
 };
 $('obsMapPick').onclick=()=>{
  if(!findDay()||obsDirectPending)return;
  const selection=$('obsPlace').value,existing=selection==='@saved'?data.observations.find(o=>o.id===obsEdit)?.place:data.places.find(p=>p.id===selection);
  const point=obsDirect?.position||existing?.position;
  if(point)map.showPlace(point,true);
  if(!obsDirect&&existing&&!$('obsLocationName').value)$('obsLocationName').value=existing.name;
  setPickMode(true,'observation');$('field-map').scrollIntoView({block:'start'});$('map').focus({preventScroll:true});
 };
 $('cancelObsLocation').onclick=()=>{clearObsDirect();map.showPlace(null);};
 function clearPlace(){
  placeEdit=null;draft=null;setPickMode(false);map.showPlace(null);$('placeName').value='';$('placeDraft').textContent='Ingen plats vald.';$('placeLegend').textContent='Spara ny plats';controls();
 }
 function showDraft(p,saved=false){
  draft=p;map.showPlace(p);$('placeDraft').textContent=saved?describePlace(p,map.zones()):describeDraftPosition(p,map.zones());controls();
 }
 function render(){
  if(!data){controls();return;}
  const days=[...data.days].sort((a,b)=>b.date.localeCompare(a.date));
  if(!days.some(d=>d.id===dayId))dayId=days[0]?.id||'';
  const sel=$('daySelect');sel.replaceChildren();if(!days.length)option(sel,'','Ingen fältdag ännu');
  for(const d of days)option(sel,d.id,d.date+(d.name?' · '+d.name:''));sel.value=dayId;
  fillPlaces();const current=findDay(),observations=data.observations.filter(o=>o.dayId===dayId).sort((a,b)=>a.time.localeCompare(b.time));
  $('obsSummary').textContent=current?observations.length+(observations.length===1?' lokal observation':' lokala observationer')+' · ej verifierade årskryss.':'Skapa en fältdag för att lägga till fynd.';
  const list=$('obsList');list.replaceChildren();
  for(const o of observations){
    const li=add(list,'li');add(li,'strong',o.species+' · '+(o.count===null?'okänt antal':o.count+' ex.'));
    add(li,'p',o.time+(o.activity?' · '+o.activity:'')+(o.age?' · '+o.age:'')+(o.place?' · '+o.place.name:''));
    if(o.place)add(li,'p',describePlace(o.place.position,map.zones()),'small');if(o.note)add(li,'p',o.note);
    const actions=add(li,'div',undefined,'field-row-actions');
    button(actions,'Redigera',()=>editObs(o));button(actions,'Ta bort',()=>{if(confirm('Ta bort denna lokala observation?'))save(s=>{s.observations=s.observations.filter(x=>x.id!==o.id);return s;},'Observation borttagen.',()=>{if(obsEdit===o.id)clearObs();});});
  }
  const pl=$('placeList');pl.replaceChildren();
  for(const p of data.places){
    const li=add(pl,'li');add(li,'strong',p.name);add(li,'p',describePlace(p.position,map.zones()),'small');
    const actions=add(li,'div',undefined,'field-row-actions');button(actions,'Visa på kartan',()=>{map.showPlace(p.position,true);$('field-map').scrollIntoView({block:'start'});});
    button(actions,'Redigera',()=>{placeEdit=p.id;$('placeName').value=p.name;$('placeLegend').textContent='Redigera plats';showDraft(structuredClone(p.position),true);$('placeName').focus();});
    button(actions,'Ta bort plats',()=>{if(confirm('Ta bort platsen ur platslistan? Redan sparade observationer behåller sin plats.'))save(s=>{s.places=s.places.filter(x=>x.id!==p.id);return s;},'Plats borttagen.',()=>{if(placeEdit===p.id)clearPlace();});});
  }
  controls();
 }
 async function load(){
  if(busy)return;busy=true;controls();
  try{
    if(!db)db=await openLocal();
    data=await readLocal(db);render();localStatus('Lokal lagring tillgänglig · '+data.days.length+' fältdagar, '+data.observations.length+' observationer.');
  }catch(e){data=null;localStatus('Lagringen kunde inte läsas. Ingen data skrivs. '+message(e),true);}
  finally{busy=false;controls();}
 }
 async function save(fn,success,after,feedback){
  if(!db||!data||busy){if(feedback)feedback('Lokal lagring är upptagen eller inte tillgänglig. Inget har ändrats.',true);return;}busy=true;controls();
  let committed=false;
  try{
    data=await mutateLocal(db,fn,data.revision);committed=true;
    if(after)after();render();localStatus(success+' Ingen överföring.');if(feedback)feedback(success+' Ingen överföring.');
  }catch(e){const msg=(committed?'Ändringen sparades lokalt, men visningen kunde inte uppdateras. Läs om lokala uppgifter. ':'Ingen ändring sparad. ')+message(e);localStatus(msg,true);if(feedback)feedback(msg,true);}
  finally{busy=false;controls();}
 }
 $('reloadLocal').onclick=()=>{if(!confirm('Läs om sparade data? Ändringar som inte har sparats i formulären försvinner.'))return;clearDay();clearObs();clearPlace();load();};
 $('dayForm').onsubmit=e=>{e.preventDefault();if(!data)return;const id=dayEdit||newId(),date=$('dayDate').value,name=$('dayName').value.trim();
  save(s=>{addOrReplace(s.days,{id,date,name});return s;},dayEdit?'Fältdag uppdaterad.':'Fältdag skapad.',()=>{dayId=id;clearDay();clearObs();});};
 $('editDay').onclick=()=>{const d=findDay();if(!d)return;dayEdit=d.id;$('dayDate').value=d.date;$('dayName').value=d.name;$('saveDay').textContent='Spara ändring';$('cancelDay').hidden=false;$('dayDate').focus();};
 $('cancelDay').onclick=clearDay;
 $('daySelect').onchange=()=>{dayId=$('daySelect').value;clearDay();clearObs();render();};
 function editObs(o){
  clearObsDirect(false);obsEdit=o.id;$('obsLegend').textContent='Redigera observation';$('saveObs').textContent='Spara ändring';$('cancelObs').hidden=false;
  $('obsSpecies').value=o.species;$('obsTime').value=o.time;$('obsCount').value=o.count??'';$('obsActivity').value=o.activity;$('obsAge').value=o.age;$('obsNote').value=o.note;fillPlaces(false);$('obsPlace').value=o.place?'@saved':'';$('obsSpecies').focus();
 }
 $('cancelObs').onclick=clearObs;
 $('obsForm').onsubmit=e=>{
  e.preventDefault();if(!findDay()||obsDirectPending)return;
  const species=$('obsSpecies').value.trim(),matches=history.filter(h=>h.name.toLocaleLowerCase('sv')===species.toLocaleLowerCase('sv')),prior=data.observations.find(o=>o.id===obsEdit),selection=$('obsPlace').value;
  let p=null,reuse=false;
  try{
   if(selection==='@direct'){
    p=directObservationPlace(obsDirect?.position,obsDirect?.id,$('obsLocationName').value);
    reuse=$('obsReusePlace').checked;
   }else p=selection==='@saved'?prior?.place:selection?data.places.find(x=>x.id===selection):null;
   if(selection&&!p)throw Error('Platsen saknas. Välj en annan plats.');
  }catch(e){obsLinkStatus(message(e),true);return;}
  const row={id:obsEdit||newId(),dayId,species,taxonId:matches.length===1?matches[0].taxonId:prior?.species===species?prior.taxonId:null,time:$('obsTime').value,count:$('obsCount').value===''?null:Number($('obsCount').value),activity:$('obsActivity').value.trim(),age:$('obsAge').value.trim(),note:$('obsNote').value,place:immutablePlace(p||null)};
  save(s=>putObservation(s,row,reuse),obsEdit?'Observation uppdaterad.':'Observation sparad lokalt.',clearObs);
 };
 $('pickGPS').onclick=()=>{try{showDraft(map.captureGPS());setPickMode(false);}catch(e){$('placeDraft').textContent=message(e);}};
 $('startMapPick').onclick=()=>{setPickMode(true);$('field-map').scrollIntoView({block:'start'});$('map').focus({preventScroll:true});};
 $('confirmMapPick').onclick=()=>{if(!picking)return;const target=pickTarget;try{
  const point=map.captureManual();if(target==='observation'){showObsDirect(point);setPickMode(false);$('obsForm').scrollIntoView({block:'start'});$('obsLocationName').focus({preventScroll:true});}
  else{showDraft(point);setPickMode(false);$('field-places').scrollIntoView({block:'start'});$('placeName').focus({preventScroll:true});}
 }catch(e){setPickMode(false);if(target==='observation'){obsLinkStatus(message(e),true);$('obsForm').scrollIntoView({block:'start'});}else{$('placeDraft').textContent=message(e);$('field-places').scrollIntoView({block:'start'});}}};
 $('cancelMapPick').onclick=()=>{const target=pickTarget;setPickMode(false);if(target==='observation'){$('obsForm').scrollIntoView({block:'start'});$('obsMapPick').focus({preventScroll:true});}else{$('field-places').scrollIntoView({block:'start'});$('startMapPick').focus({preventScroll:true});}};
 $('cancelPlace').onclick=clearPlace;
 $('placeForm').onsubmit=e=>{e.preventDefault();if(!draft)return;const p={id:placeEdit||newId(),name:$('placeName').value.trim(),position:structuredClone(draft)};
  save(s=>{addOrReplace(s.places,p);return s;},placeEdit?'Plats uppdaterad.':'Plats sparad lokalt.',clearPlace);};
 $('backup').onclick=()=>{if(!data)return;try{download('MASA-privat-backup-'+dateSV()+'.json','application/json',JSON.stringify(backupObject(data),null,2)+'\n');backupStatus('Privat backup förberedd för lokal nedladdning. Ingen överföring till server.');}catch(e){backupStatus('Backup kunde inte förberedas. '+message(e),true);}};
 $('restore').onchange=async()=>{const file=$('restore').files[0];$('restore').value='';if(!file)return;backupStatus('Kontrollerar vald backup…');try{
  if(file.size>25*1024*1024)throw Error('Backupfilen är större än 25 MB. Inget importerat.');
  const incoming=parseBackup(await file.text());if(!confirm('Läs tillbaka '+incoming.observations.length+' observationer? Befintliga poster skrivs inte över.')){backupStatus('Återläsning avbruten. Inget ändrat.');return;}
  await save(s=>mergeBackup(s,incoming),'Backup återläst och förenad.',()=>{clearDay();clearObs();clearPlace();},backupStatus);
 }catch(e){const msg='Backup avvisad. '+message(e);localStatus(msg,true);backupStatus(msg,true);}};
 $('csvExport').onclick=()=>{try{if(!data)return;const only=$('csvDay').checked;if(only&&!findDay())throw Error('Välj en aktiv fältdag först.');download('MASA-faltobs-'+dateSV()+'.csv','text/csv;charset=utf-8',exportCSV(data,{includeCoordinates:$('csvCoordinates').checked,includeNotes:$('csvNotes').checked,includeExactTime:$('csvExactTime').checked,dayId:only?dayId:null}));}catch(e){localStatus(message(e),true);}};
 function renderHistory(){
  if(!historyReady)return;
  const search=$('historySearch').value.trim().toLocaleLowerCase('sv'),filter=$('historyFilter').value;
  const rows=history.filter(r=>(filter==='all'||(filter==='2026')===r.in2026)&&(!search||(r.name+' '+r.latin).toLocaleLowerCase('sv').includes(search)));
  $('historyStatus').textContent=rows.length+' listposter i urvalet · '+history.length+' i äldre uttag (geografi/täckning ej oberoende verifierad).';
  const list=$('historyList');list.replaceChildren();
  for(const r of rows.slice(0,historyLimit)){
   const li=add(list,'li');add(li,'strong',r.name);add(li,'p',r.latin+' · '+(r.in2026?'Markerad 2026 i äldre uttag':'Inte markerad 2026 i äldre uttag'));
   if(!r.strong)add(li,'p','Originalutdraget markerar svagt gränsunderlag; geografiskt belägg saknas i denna fil.','small');
   button(li,'Notera som lokal observation',()=>{if(!findDay()){ $('field-days').scrollIntoView({block:'start'});$('dayDate').focus();localStatus('Skapa eller välj fältdag först.',true);return;}clearObs();$('obsSpecies').value=r.name;$('field-days').scrollIntoView({block:'start'});$('obsSpecies').focus();});
  }
  $('historyMore').hidden=rows.length<=historyLimit;
 }
 for(const id of ['historySearch','historyFilter'])$(id).addEventListener('input',()=>{historyLimit=20;renderHistory();});
 $('historyMore').onclick=()=>{historyLimit+=30;renderHistory();};
 loadLegacyHistory().then(rows=>{history=rows;historyReady=true;const dl=$('speciesSuggestions');dl.replaceChildren();for(const h of history)option(dl,h.name,h.latin);renderHistory();}).catch(()=>{$('historyStatus').textContent='Det äldre artregistret eller dess källidentitet saknas eller matchar inte. Inga listposter eller förekomstanspråk visas.';});
 let aggregates=null,aggregateLimit=20,aggregateCached=false;
 const months=['januari','februari','mars','april','maj','juni','juli','augusti','september','oktober','november','december'];
 function renderAggregates(){
  const list=$('aggregateList');list.replaceChildren();
  if(!aggregates||aggregates.status==='not-produced')return;
  const term=$('aggregateSearch').value.trim().toLocaleLowerCase('sv'),rows=aggregates.rows.filter(r=>!term||r.name.toLocaleLowerCase('sv').includes(term));
  for(const r of rows.slice(0,aggregateLimit)){const li=add(list,'li');add(li,'strong',r.name);
   const sub=add(li,'ul');for(const m of r.months)add(sub,'li',months[m.month-1]+': '+bandLabels[m.band]+(m.areaHint?' · '+areaLabels[m.areaHint]:''));}
  if(!rows.length)add(list,'li','Inga visningsbara granskade celler för urvalet; ingen frånvaroslutsats.');
  $('aggregateMore').hidden=rows.length<=aggregateLimit;
 }
 $('aggregateSearch').oninput=()=>{aggregateLimit=20;renderAggregates();};$('aggregateMore').onclick=()=>{aggregateLimit+=30;renderAggregates();};
 async function refreshAggregates(){
  try{
   const r=await fetch(new URL('./historical-aggregates.json',import.meta.url),{cache:'no-store',credentials:'same-origin'});
   if(!r.ok||r.redirected||!/json/i.test(r.headers.get('content-type')||''))throw Error('Historical data unavailable');
   aggregates=validateHistoricalAggregates(await r.json());aggregateCached=r.headers.get('X-Masa-Offline')==='1';
   if(aggregates.status==='not-produced'){$('aggregateSearch').disabled=true;$('aggregateMore').hidden=true;$('aggregateList').replaceChildren();$('historicalAggregateStatus').textContent='Inga granskade historiska tids- eller områdesaggregat har exporterats ännu. Privat källsnapshot och säker artgranskning krävs.';return;}
   const c=aggregates.coverage;
   $('historicalAggregateStatus').textContent='SLU Artdatabanken / Artportalen, SOS WFS. '+c.completeYears+' fullständiga källintervallår ('+c.firstYear+'–'+c.lastYear+'), inte fullständig ekologisk inventering. Batchuttag '+formatDate(c.retrievedFrom)+' till '+formatDate(c.retrievedTo)+'. '+(aggregateCached?'Cachelagrad kopia. ':'')+(aggregates.status==='limited'?'Inga celler möter säkerhetsgrinden.':'Relativa stödintervall, inte individantal.');
   $('aggregateSearch').disabled=false;renderAggregates();
  }catch{aggregates=null;$('aggregateSearch').disabled=true;$('aggregateMore').hidden=true;$('historicalAggregateStatus').textContent='Granskat historiskt aggregat saknas eller kan inte valideras. Ingen tids-/områdesuppgift visas.';$('aggregateList').replaceChildren();}
 }
 refreshAggregates();navigator.serviceWorker?.addEventListener('controllerchange',refreshAggregates);
 const area={as:'Historiskt främst Söderåsen',a:'Historiskt främst Ån/mellanzonen',both:'Historiskt stöd i båda'};
 function clearTips(text){$('publicNext').replaceChildren();$('publicHits').replaceChildren();$('publicNextStatus').textContent=text;}
 async function refreshPublic(){
  const n=++seq;clearTips('Kontrollerar aktuell prognos…');
  const [yearResult,nextResult,findResult]=await Promise.allSettled(['species','next','finds'].map(publicJSON));if(n!==seq)return;
  const y=yearResult.status==='fulfilled'?yearResult.value:null,ns=nextResult.status==='fulfilled'?nextResult.value:null,fs=findResult.status==='fulfilled'?findResult.value:null;
  const v=publicPresentation({year:y,next:ns,finds:fs,online:navigator.onLine}),p=v.progress;
  $('publicSpecies').replaceChildren();$('publicCount').textContent=p.state==='verified'?p.count+' av 170 arter':p.state==='prestart'?'Ej startat':'Ej verifierad – antal okänt';
  for(const r of p.species)add($('publicSpecies'),'li',r.name);
  $('publicStatus').textContent=p.state==='verified'?'Verifierad till '+formatDate(p.verifiedAt)+'. '+(y?.cached||!navigator.onLine?'Offlinekopia, inte aktuellt underlag.':'Senare fynd kan tillkomma.'):'Årslistans fullständighet är inte verifierad. Inga lokala obs räknas in.';
  clearTips(v.message);for(const c of v.candidates){const li=add($('publicNext'),'li');add(li,'strong',c.name+' · '+c.score+' p');if(c.areaHint)add(li,'p',area[c.areaHint]);}
  for(const h of v.hits)add($('publicHits'),'li','✓ '+h.name+' · träff enligt publikt verifierat tipsunderlag');
 }
 $('refreshPublic').onclick=refreshPublic;window.addEventListener('offline',()=>{seq++;clearTips('Offline – inga dagsaktuella tips visas.');$('publicStatus').textContent+=' · Offline, inte aktuell kontroll.';});
 window.addEventListener('online',refreshPublic);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshPublic();});
 const timer=setInterval(()=>{if(!document.hidden)refreshPublic();},60000);window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});
 load();refreshPublic();navigator.serviceWorker?.ready.then(()=>refreshPublic()).catch(()=>{});
 return {mapReady:()=>{if(data)render();}};
}
