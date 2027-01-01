// Local-only data model. Neither a verified year list nor an Artportalen payload.
import {project, classify, geometryRelation} from './geo.mjs';
export const SCHEMA=1, BOUNDARY='MASA-2027-FYRA-V1.0', ZONE='Europe/Stockholm';
const keys=(o,k)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===k.slice().sort().join('|');
const text=(s,max,required=false)=>typeof s==='string'&&s.length<=max&&(!required||!!s.trim())&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(s);
const oneLine=(s,max,required=false)=>text(s,max,required)&&!/[\r\n\t]/.test(s);
const id=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(s);
const day=s=>typeof s==='string'&&/^2027-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const time=s=>typeof s==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s);
export const dateSV=(now=new Date())=>new Intl.DateTimeFormat('sv-SE',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
export const timeSV=(now=new Date())=>new Intl.DateTimeFormat('sv-SE',{timeZone:ZONE,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
export const emptyStore=()=>({schemaVersion:SCHEMA,boundaryVersion:BOUNDARY,revision:0,days:[],places:[],observations:[]});
export const newId=()=>crypto.randomUUID();
export function validPosition(p){
  return keys(p,['kind','lon','lat','accuracyM','capturedAt'])&&['gps','manual'].includes(p.kind)&&Number.isFinite(p.lat)&&Math.abs(p.lat)<=90&&Number.isFinite(p.lon)&&Math.abs(p.lon)<=180&&
    (p.kind==='gps'?Number.isFinite(p.accuracyM)&&p.accuracyM>0&&Number.isFinite(p.capturedAt)&&p.capturedAt>0&&p.capturedAt<Date.UTC(2100,0,1):p.accuracyM===null&&p.capturedAt===null);
}
const place=p=>keys(p,['id','name','position'])&&id(p.id)&&oneLine(p.name,120,true)&&validPosition(p.position);
export function validateStore(s){
  if(!keys(s,['schemaVersion','boundaryVersion','revision','days','places','observations'])||s.schemaVersion!==SCHEMA||s.boundaryVersion!==BOUNDARY||!Number.isSafeInteger(s.revision)||s.revision<0||![s.days,s.places,s.observations].every(Array.isArray)||s.days.length>366||s.places.length>5000||s.observations.length>50000)throw Error('Felaktig eller ej stödd lokal dataversion.');
  const unique=(a)=>new Set(a.map(x=>x.id)).size===a.length;
  if(!s.days.every(d=>keys(d,['id','date','name'])&&id(d.id)&&day(d.date)&&oneLine(d.name,120))||!unique(s.days)||new Set(s.days.map(d=>d.date)).size!==s.days.length)throw Error('Felaktiga eller dubbla fältdagar.');
  if(!s.places.every(place)||!unique(s.places))throw Error('Felaktiga eller dubbla platser.');
  const days=new Map(s.days.map(d=>[d.id,d]));
  if(!s.observations.every(o=>keys(o,['id','dayId','species','taxonId','time','count','activity','age','note','place'])&&id(o.id)&&days.has(o.dayId)&&oneLine(o.species,120,true)&&
    (o.taxonId===null||typeof o.taxonId==='string'&&/^[1-9]\d{0,19}$/.test(o.taxonId))&&time(o.time)&&
    (o.count===null||Number.isSafeInteger(o.count)&&o.count>=1&&o.count<=10000000)&&oneLine(o.activity,120)&&oneLine(o.age,120)&&text(o.note,4000)&&(o.place===null||place(o.place)))||!unique(s.observations))throw Error('Felaktiga lokala observationer.');
  return s;
}
export function immutablePlace(p){return p===null?null:structuredClone(p);}
export function addOrReplace(rows,row){
  const i=rows.findIndex(r=>r.id===row.id);if(i<0)rows.push(row);else rows[i]=row;
}
export function mergeBackup(current,backup){
  validateStore(current);validateStore(backup);
  const result=structuredClone(current);
  for(const k of ['days','places','observations']){
    const lookup=new Map(result[k].map(x=>[x.id,x]));
    for(const row of backup[k]){
      const existing=lookup.get(row.id);
      if(existing&&canonical(existing)!==canonical(row))throw Error('Backup innehåller en annan version av samma post. Inget har ändrats.');
      if(!existing){result[k].push(structuredClone(row));lookup.set(row.id,row);}
    }
  }
  return validateStore(result);
}
function canonical(v){return v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';}
export const backupObject=(store,now=new Date())=>({format:'MASA-field-backup',version:1,exportedAt:now.toISOString(),data:structuredClone(validateStore(store))});
export function parseBackup(raw){
  const b=JSON.parse(raw);if(!keys(b,['format','version','exportedAt','data'])||b.format!=='MASA-field-backup'||b.version!==1||typeof b.exportedAt!=='string'||!Number.isFinite(Date.parse(b.exportedAt)))throw Error('Inte en giltig fältbackup.');
  return validateStore(b.data);
}
// Inverse of the unchanged project() for the local map. Reject nonconvergence.
export function unproject(x,y){
  if(!Number.isFinite(x)||!Number.isFinite(y)||x<300000||x>500000||y<6100000||y>6300000)return null;
  let lon=15+(x-500000)/62000,lat=y/111000;
  for(let i=0;i<12;i++){
    const p=project(lon,lat);if(!p)return null;
    const dx=x-p[0],dy=y-p[1];if(Math.hypot(dx,dy)<.02)return {lon,lat};
    const h=1e-5,a=project(lon+h,lat),b=project(lon,lat+h);
    const j00=(a[0]-p[0])/h,j10=(a[1]-p[1])/h,j01=(b[0]-p[0])/h,j11=(b[1]-p[1])/h,det=j00*j11-j01*j10;
    if(!det||!Number.isFinite(det))return null;
    lon+=(dx*j11-dy*j01)/det;lat+=(dy*j00-dx*j10)/det;
  }return null;
}
export function captureGPS(fix,zones,now=Date.now(),isDemo=false){
  if(isDemo||classify(fix,zones,now).status==='unknown')throw Error('Ingen aktuell verklig GPS-fix. Mät igen; testpositioner sparas inte.');
  return {kind:'gps',lon:fix.lon,lat:fix.lat,accuracyM:fix.accuracy,capturedAt:fix.timestamp};
}
export function directObservationPlace(position,idValue,name,now=Date.now()){
  if(!validPosition(position))throw Error('Kopplad plats saknas eller är ogiltig.');
  if(position.kind==='gps'&&(now-position.capturedAt>60000||now-position.capturedAt< -10000))throw Error('GPS-fixen är inaktuell. Mät om, justera manuellt eller välj en sparad plats.');
  const p={id:idValue,name:name.trim(),position:structuredClone(position)};
  if(!place(p))throw Error('Ange ett giltigt platsnamn.');
  return p;
}
export function putObservation(state,row,reuse=false){
  // One transaction's state; the reusable place and observation succeed or fail together.
  if(reuse){
    if(!row.place||state.places.some(p=>p.id===row.place.id))throw Error('Ny återanvändbar plats har motstridig identitet.');
    state.places.push(immutablePlace(row.place));
  }
  addOrReplace(state.observations,row);
  return validateStore(state);
}
export function manualPosition(x,y){
  const p=unproject(x,y);if(!p)throw Error('Kartans mittpunkt ligger utanför det lokala kartunderlaget.');
  return {kind:'manual',...p,accuracyM:null,capturedAt:null};
}
const label={as:'Åsen',a:'Ån',both:'Båda',middle:'Mellanzon',outside:'Utanför',category:'Delområde osäkert',uncertain:'Nära yttergräns – osäkert',unknown:'Okänd'};
export function describePlace(p,zones){
  if(!validPosition(p)||!zones)return 'Platsbedömning saknas';
  if(p.kind==='gps'){
    const r=classify({lat:p.lat,lon:p.lon,accuracy:p.accuracyM,timestamp:p.capturedAt},zones,p.capturedAt,30,true);
    return 'Sparad GPS-mätning (±'+Math.round(p.accuracyM)+' m; '+new Intl.DateTimeFormat('sv-SE',{timeZone:ZONE,dateStyle:'short',timeStyle:'short'}).format(new Date(p.capturedAt))+'): '+(label[r.status]||'Okänd')+'. Inte aktuell GPS.';
  }
  const point=project(p.lon,p.lat);if(!point)return 'Manuell kartpunkt – områdestillhörighet okänd.';
  const a=geometryRelation(point,zones.as),b=geometryRelation(point,zones.a),u=geometryRelation(point,zones.union);
  const nominal=a.inside&&b.inside?'both':a.inside?'as':b.inside?'a':u.inside?'middle':'outside';
  return 'Manuell kartpunkt – '+(u.distance<=30?'nära yttergräns, osäkert':label[nominal])+'. Ingen uppmätt GPS-noggrannhet.';
}
// A draft is not a stored snapshot. Re-evaluate age with the unchanged classifier.
export function describeDraftPosition(p,zones,now=Date.now()){
  if(!validPosition(p)||!zones)return 'Osparat platsutkast – områdesbedömning saknas.';
  if(p.kind==='manual')return 'Osparat utkast · '+describePlace(p,zones);
  const accuracy='±'+Math.round(p.accuracyM)+' m, mätt '+new Intl.DateTimeFormat('sv-SE',{timeZone:ZONE,dateStyle:'short',timeStyle:'short'}).format(new Date(p.capturedAt));
  const r=classify({lat:p.lat,lon:p.lon,accuracy:p.accuracyM,timestamp:p.capturedAt},zones,now);
  if(r.status==='unknown')return 'Osparat GPS-utkast · inaktuell eller ogiltig fix ('+accuracy+'). Ingen aktuell områdesbedömning. Mät om eller justera manuellt innan du sparar.';
  return 'Osparat GPS-utkast · aktuell fix ('+accuracy+'): '+(label[r.status]||'Okänd')+'. Noggrannhet enligt webbläsaren.';
}
export function roundTime(t){if(!time(t))throw Error('Ogiltig tid');return t.slice(0,3)+String(Math.floor(Number(t.slice(3))/10)*10).padStart(2,'0');}
// Quoting every column protects delimiters; apostrophe neutralizes spreadsheet formulas.
export function csvCell(value){
  let s=value==null?'':String(value);
  if(/^[\s\uFEFF]*[=+\-@]/u.test(s)||/^[\t\r\n]/.test(s))s="'"+s;
  return '"'+s.replace(/"/g,'""')+'"';
}
export function exportCSV(store,{includeCoordinates=false,includeNotes=false,includeExactTime=false,dayId=null}={}){
  validateStore(store);const ds=new Map(store.days.map(d=>[d.id,d]));
  const cols=['Art','Dyntaxa-ID (förslag)','Datum','Tid (lokal, nedåt 10 min)','Antal','Aktivitet','Ålder','Plats','Platskälla','GPS-noggrannhet m','GPS-mättid (UTC)','Fältdag','Status'];
  if(includeExactTime)cols.push('Sparad tid (exakt minut, privat lokal tid)');
  if(includeCoordinates)cols.push('Latitud WGS84','Longitud WGS84');
  if(includeNotes)cols.push('Privat anteckning');
  const rows=[cols];
  for(const o of store.observations.filter(o=>!dayId||o.dayId===dayId).sort((a,b)=>ds.get(a.dayId).date.localeCompare(ds.get(b.dayId).date)||a.time.localeCompare(b.time))){
    const p=o.place?.position,d=ds.get(o.dayId);
    const row=[o.species,o.taxonId,d.date,roundTime(o.time),o.count,o.activity,o.age,o.place?.name,p?.kind==='gps'?'sparad GPS (inte aktuell)':p?.kind==='manual'?'manuell kartpunkt (ej GPS)':'',p?.accuracyM,p?.capturedAt?new Date(p.capturedAt).toISOString():'',d.name,'Lokal – ej verifierad/rapporterad'];
    if(includeExactTime)row.push(o.time);
    if(includeCoordinates)row.push(p?p.lat.toFixed(p.kind==='manual'?4:5):'',p?p.lon.toFixed(p.kind==='manual'?4:5):'');
    if(includeNotes)row.push(o.note);
    rows.push(row);
  }
  return '\uFEFF'+rows.map(r=>r.map(csvCell).join(';')).join('\r\n')+'\r\n';
}
