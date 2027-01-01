import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {emptyStore,validateStore,mergeBackup,parseBackup,backupObject,immutablePlace,exportCSV,csvCell,roundTime,dateSV,captureGPS,describePlace,describeDraftPosition,manualPosition,unproject,directObservationPlace,putObservation} from '../../docs/faltkarta/field-core.mjs';
import {project,classify} from '../../docs/faltkarta/geo.mjs';
const data=JSON.parse(readFileSync(new URL('../../docs/faltkarta/map-data.json',import.meta.url))),cases=JSON.parse(readFileSync(new URL('../../docs/faltkarta/testfall-v1.json',import.meta.url))).cases,z=data.zones;
const now=Date.parse('2027-01-01T11:37:00Z');
function fix(i){return {lon:cases[i].lon_lat[0],lat:cases[i].lon_lat[1],accuracy:cases[i].accuracy_m,timestamp:now};}
function state(){
 const s=emptyStore();s.days=[{id:'d1',date:'2027-01-01',name:'SYNTH dag'}];const p={id:'p1',name:'SYNTH plats',position:captureGPS(fix(0),z,now)};
 s.places=[p];s.observations=[{id:'o1',dayId:'d1',species:'TESTFÅGEL',taxonId:null,time:'12:37',count:2,activity:'födosök',age:'adult',note:'=FORMULA("syntetisk")',place:immutablePlace(p)},{id:'o2',dayId:'d1',species:'TESTFÅGEL',taxonId:null,time:'13:49',count:null,activity:'',age:'',note:'',place:null}];return s;
}
test('real geometry fixtures preserve existing classifier',()=>{
 for(let i=0;i<8;i++)assert.equal(classify(fix(i),z,now).status,['as','a','both','outside','uncertain','uncertain','category','middle'][i]);
 assert.equal(classify(null,z,now).status,'unknown');
});
test('GPS stale/future/invalid/demo rejected; uncertain allowed and labelled',()=>{
 for(const candidate of [{...fix(0),timestamp:now-60001},{...fix(0),timestamp:now+10001},{...fix(0),accuracy:0},null])assert.throws(()=>captureGPS(candidate,z,now));
 assert.throws(()=>captureGPS(fix(0),z,now,true));
 const p=captureGPS(fix(4),z,now);assert.equal(p.accuracyM,30);assert.match(describePlace(p,z),/osäkert|osäker/);assert.match(describePlace(p,z),/Inte aktuell GPS/);
});
test('manual conversion same geography without manufactured accuracy or timestamp',()=>{
 for(let i=0;i<8;i++){const f=fix(i),xy=project(f.lon,f.lat),inv=unproject(...xy);assert.ok(Math.hypot(inv.lon-f.lon,inv.lat-f.lat)<1e-6);const manual=manualPosition(...xy);assert.equal(manual.kind,'manual');assert.equal(manual.accuracyM,null);assert.equal(manual.capturedAt,null);assert.match(describePlace(manual,z),/Ingen uppmätt GPS/);}
 assert.match(describePlace(manualPosition(...project(fix(4).lon,fix(4).lat)),z),/osäkert/);
 assert.throws(()=>manualPosition(0,0));
});
test('multi-observation per species, independent immutable place snapshots',()=>{
 const s=state();validateStore(s);s.places[0].name='edited';assert.equal(s.observations[0].place.name,'SYNTH plats');s.places=[];validateStore(s);
 assert.equal(s.observations.length,2);
});
test('reject malformed IDs, duplicate days, time and count, bad coordinates, unknown fields',()=>{
 for(const edit of [s=>s.days.push({id:'d2',date:'2027-01-01',name:''}),s=>s.observations[0].dayId='missing',s=>s.observations[0].time='25:00',s=>s.observations[0].count=0,s=>s.observations[0].place.position.lon=181,s=>s.observations[0].place.position.capturedAt=1e20,s=>s.observations[0].privateField=1,s=>s.observations[0].species='bad\nname']){const s=state();edit(s);assert.throws(()=>validateStore(s));}
});
test('backup roundtrip, merge idempotent and conflict fails without change',()=>{
 const s=state(),backup=parseBackup(JSON.stringify(backupObject(s,new Date(now))));assert.deepEqual(backup,s);assert.deepEqual(mergeBackup(s,backup),s);
 const conflict=structuredClone(s);conflict.observations[0].note='edited';assert.throws(()=>mergeBackup(s,conflict));
 assert.deepEqual(s,state());assert.throws(()=>parseBackup('{"data":{}}'));assert.throws(()=>parseBackup('{'));
 const independent=emptyStore();independent.days=[{id:'d2',date:'2027-01-02',name:''}];assert.equal(mergeBackup(s,independent).days.length,2);
});
test('CSV default excludes exact positions and notes; optional fields labelled and safe',()=>{
 const s=state(),defaultCSV=exportCSV(s);assert.match(defaultCSV,/12:30/);assert.match(defaultCSV,/13:40/);assert.doesNotMatch(defaultCSV,/Latitud|FORMULA/);assert.equal((defaultCSV.match(/TESTFÅGEL/g)||[]).length,2);
 const expanded=exportCSV(s,{includeCoordinates:true,includeNotes:true});assert.match(expanded,/Latitud WGS84/);assert.match(expanded,/"'=FORMULA\(""syntetisk""\)"/);assert.match(expanded,/Lokal – ej verifierad\/rapporterad/);
});
test('CSV cells escape formula prefixes, whitespace, tabs, newlines, separators and quotes',()=>{
 for(const input of ['=2+3','+SUM(1)','-2+3','@HYPERLINK','  =2','\tformula','\n=1','\uFEFF=1'])assert.ok(csvCell(input).startsWith('"\x27'),JSON.stringify(input));
 assert.equal(csvCell('a;"b"'),'"a;""b"""');
 assert.equal(roundTime('23:59'),'23:50');assert.equal(roundTime('00:00'),'00:00');
 assert.equal(dateSV(new Date('2026-12-31T23:05:00Z')),'2027-01-01');
});
import {publicPresentation,verifyLegacyHistory} from '../../docs/faltkarta/field-companion.mjs';
const at=new Date('2027-01-01T10:00:00Z'),bound='MASA-2027-FYRA-V1.0';
const wrap=body=>({body,cached:false});
const publicFinds=()=>wrap({schemaVersion:1,year:2027,boundaryVersion:bound,status:'not-imported',finds:[]});
const publicYear=()=>wrap({year:2027,goal:170,boundaryVersion:bound,status:'verified',verifiedAt:'2027-01-01T09:50:00Z',species:[{taxonId:'900001',name:'TESTFÅGEL KRYSS'}]});
const publicTips=()=>wrap({schemaVersion:3,year:2027,boundaryVersion:bound,status:'ready',reason:'ok',generatedAt:'2027-01-01T09:55:00Z',day:'2027-01-01',endDay:'2027-01-30',validUntil:'2027-01-01T15:00:00Z',coverage:{complete:true,completeYears:[2021,2022,2023,2024,2025],completedBatches:5,pendingBatches:0,acceptedRecords:50},candidates:[{taxonId:'900002',name:'TESTFÅGEL TIPS',score:20,areaHint:'as'}],hits:[],hitHours:72});
test('public year + tips require independently valid, current consistent snapshots',()=>{
 const y=publicYear(),n=publicTips(),f=publicFinds(),v=publicPresentation({year:y,next:n,finds:f,now:at});assert.equal(v.progress.count,1);assert.equal(v.candidates.length,1);
 for(const input of [{year:null},{next:null},{finds:null},{online:false},{year:{...y,cached:true}},{next:{...n,cached:true}},{finds:{...f,cached:true}},{now:new Date('2027-01-02T00:00:00Z')}])assert.equal(publicPresentation({year:y,next:n,finds:f,now:at,...input}).candidates.length,0);
 y.body.species.push({taxonId:'900002',name:'TESTFÅGEL TIPS'});assert.equal(publicPresentation({year:y,next:n,finds:f,now:at}).candidates.length,0);
});
test('actual released wait state stays unknown and no tips',()=>{
 const source=n=>wrap(JSON.parse(readFileSync(new URL('../../docs/data/'+n+'.json',import.meta.url))));
 const v=publicPresentation({year:source('species'),next:source('next'),finds:source('finds'),now:at});assert.equal(v.progress.count,null);assert.equal(v.candidates.length,0);assert.equal(v.hits.length,0);assert.match(v.message,/Inga tips visas/);
});

test('exact stored observation minute requires explicit extra CSV column; rounded reporting remains',()=>{
 const s=state(),plain=exportCSV(s),exact=exportCSV(s,{includeExactTime:true,includeNotes:true});
 assert.doesNotMatch(plain,/12:37|13:49|Sparad tid/);
 assert.match(exact,/Sparad tid \(exakt minut, privat lokal tid\)/);assert.match(exact,/12:37/);assert.match(exact,/13:49/);
 assert.match(exact,/12:30/);assert.match(exact,/13:40/);assert.match(exact,/"'=FORMULA/);assert.doesNotMatch(exact,/Latitud/);
});
test('older history is bound to exact documented bytes but cannot assert verified geography',async()=>{
 const bytes=readFileSync(new URL('../../docs/data/history.json',import.meta.url));
 const manifest=JSON.parse(readFileSync(new URL('../../docs/faltkarta/history-provenance.json',import.meta.url)));
 const rows=await verifyLegacyHistory(bytes,manifest);assert.equal(rows.length,243);assert.equal(rows.filter(r=>r.in2026).length,175);
 assert.equal(manifest.status,'documented-unverified');assert.equal(manifest.originalGeometryHashVerified,false);
 await assert.rejects(verifyLegacyHistory(Buffer.concat([bytes,Buffer.from(' ')]),manifest));
 await assert.rejects(verifyLegacyHistory(bytes,{...manifest,status:'verified'}));
 await assert.rejects(verifyLegacyHistory(bytes,{...manifest,originalRequestAndBatchReceiptsVerified:true}));
});

test('backup region is adjacent to input, descriptive and live; core conflict and success unchanged',()=>{
 const html=readFileSync(new URL('../../docs/faltkarta/index.html',import.meta.url),'utf8');
 const section=html.slice(html.indexOf('id="field-export"'));
 assert.match(section,/<input id="restore"[^>]*aria-describedby="backupStatus"[^>]*>/);
 assert.match(section,/<p id="backupStatus"[^>]*role="status"[^>]*aria-live="polite"[^>]*aria-atomic="true"/);
 assert.ok(section.indexOf('id="backupStatus"')>section.indexOf('id="restore"')&&section.indexOf('id="backupStatus"')<section.indexOf('id="csvFields"'));
 const s=state();assert.deepEqual(mergeBackup(s,structuredClone(s)),s);
 const conflict=structuredClone(s);conflict.observations[0].count=99;assert.throws(()=>mergeBackup(s,conflict));assert.equal(s.observations[0].count,2);
});

test('direct GPS reuse + immutable observation snapshot, stale or invalid capture fails',()=>{
 const s=state(),gps=captureGPS(fix(0),z,now);
 const p=directObservationPlace(gps,'direct','SYNTH GPS',now+1000);
 const row={...s.observations[0],id:'new',place:immutablePlace(p)};
 const result=putObservation(structuredClone(s),row,true);assert.equal(result.observations.length,3);assert.equal(result.places.length,2);
 result.places[1].name='edited';assert.equal(result.observations[2].place.name,'SYNTH GPS');
 for(const bad of [null,{...gps,accuracyM:0},{...gps,capturedAt:now-61000},{...gps,capturedAt:now+11000}])assert.throws(()=>directObservationPlace(bad,'x','SYNTH',now));
 assert.throws(()=>directObservationPlace(gps,'x','',now));assert.throws(()=>putObservation(result,row,true));
 const manual=manualPosition(...project(fix(4).lon,fix(4).lat)),mp=directObservationPlace(manual,'m','SYNTH MANUAL',now+999999);
 assert.equal(mp.position.kind,'manual');assert.equal(mp.position.capturedAt,null);assert.equal(mp.position.accuracyM,null);
 const privateOnly=putObservation(structuredClone(s),{...row,place:mp},false);assert.equal(privateOnly.places.length,1);assert.equal(privateOnly.observations.length,3);
});

test('fresh unsaved GPS, stale draft, saved GPS snapshot and manual adjustment have distinct truthful text',()=>{
 const p=captureGPS(fix(0),z,now);
 const fresh=describeDraftPosition(p,z,now);assert.match(fresh,/Osparat GPS-utkast · aktuell fix/);assert.match(fresh,/±5 m/);assert.doesNotMatch(fresh,/Sparad GPS-mätning|Inte aktuell GPS/);
 const stale=describeDraftPosition(p,z,now+60001);assert.match(stale,/inaktuell eller ogiltig fix/);assert.match(stale,/Ingen aktuell områdesbedömning/);
 assert.throws(()=>directObservationPlace(p,'z','SYNTH',now+60001));
 const saved=describePlace(p,z);assert.match(saved,/Sparad GPS-mätning/);assert.match(saved,/Inte aktuell GPS/);
 const manual=manualPosition(...project(fix(4).lon,fix(4).lat));const text=describeDraftPosition(manual,z,now);
 assert.match(text,/Osparat utkast · Manuell kartpunkt/);assert.match(text,/Ingen uppmätt GPS/);assert.doesNotMatch(text,/±|mätt [0-9]/);
});
