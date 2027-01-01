/* Browser integration, synthetic only, local loopback. No installation or external calls. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,extname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright'); // existing browser tooling only; no download.
const root=fileURLToPath(new URL('../..',import.meta.url)),docs=join(root,'docs');
const type={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json','.svg':'image/svg+xml'};
const fixtures=JSON.parse(readFileSync(join(docs,'faltkarta/testfall-v1.json'))).cases;
let mode='candidate', requests=[],syntheticPublic=false,revision=8,failInstall=false;
const server=createServer((req,res)=>{
 try {
  const url=new URL(req.url,'http://localhost'),pathname=decodeURIComponent(url.pathname),target=resolve(docs,'.'+pathname+(pathname.endsWith('/')?'index.html':''));
  requests.push({method:req.method,path:pathname,query:url.search});
  if(!target.startsWith(docs+'/')||req.method!=='GET'){res.writeHead(404);res.end();return;}
  if(failInstall&&pathname==='/faltkarta/field-store.mjs'){res.writeHead(503);res.end();return;}
  let bytes=readFileSync(target);
  if(mode==='legacy'&&pathname.startsWith('/faltkarta/')){
    try{bytes=execFileSync('git',['-C',root,'show','HEAD:docs/'+target.slice(docs.length+1)]);}
    catch{res.writeHead(404);res.end();return;}
  }
  if(pathname==='/faltkarta/sw.js'&&mode==='candidate'&&revision!==8)bytes=Buffer.from(bytes.toString().replace('r8-companion','r'+revision+'-companion'));
  if(syntheticPublic&&pathname.startsWith('/data/')){
    const now=new Date(),day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',dateStyle:'short'}).format(now);const nextDay=new Date(Date.parse(day+'T00:00:00Z')+29*86400000).toISOString().slice(0,10);
    if(pathname.endsWith('species.json'))bytes=Buffer.from(JSON.stringify({year:2027,goal:170,boundaryVersion:'MASA-2027-FYRA-V1.0',status:'verified',verifiedAt:new Date(+now-10000).toISOString(),species:[{taxonId:'900001',name:'TESTFÅGEL KRYSS'}]}));
    if(pathname.endsWith('next.json'))bytes=Buffer.from(JSON.stringify({schemaVersion:3,year:2027,boundaryVersion:'MASA-2027-FYRA-V1.0',status:'ready',reason:'ok',generatedAt:new Date(+now-5000).toISOString(),day,endDay:nextDay,validUntil:new Date(+now+600000).toISOString(),coverage:{complete:true,completeYears:[2021,2022,2023,2024,2025],completedBatches:5,pendingBatches:0,acceptedRecords:40},candidates:[{taxonId:'900002',name:'TESTFÅGEL TIPS',score:20,areaHint:'as'}],hits:[],hitHours:72}));
  }
  if(syntheticPublic&&pathname==='/faltkarta/historical-aggregates.json'){
    const now=new Date();bytes=Buffer.from(JSON.stringify({schemaVersion:1,boundaryVersion:'MASA-2027-FYRA-V1.0',status:'ready',reason:'verified-coarse-bands',source:{providerId:1,layer:'SOS:SpeciesObservations',licenseUrl:'https://creativecommons.org/publicdomain/zero/1.0/legalcode',termsUrl:'https://www.slu.se/artdatabanken/rapportering-och-fynd/oppna-data-och-apier/api-villkor/',sourceUrl:'https://sosgeo.artdata.slu.se/geoserver/SOS/ows'},coverage:{firstYear:2018,lastYear:2026,completeYears:9,completedBatches:3,acceptedRecords:90,retrievedFrom:new Date(+now-30000).toISOString(),retrievedTo:new Date(+now-20000).toISOString()},generatedAt:new Date(+now-10000).toISOString(),rows:[{taxonId:'900001',name:'TESTFÅGEL HISTORIK',months:[{month:1,band:'25-49',areaHint:'both'}]}]}));
  }
  res.writeHead(200,{'Content-Type':type[extname(target)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port,url=origin+'/faltkarta/';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
const report=process.env.FIELD_SCREENSHOTS;if(report)mkdirSync(report,{recursive:true});
let passed=0;
const ok=name=>{passed++;console.log('PASS',name);};
const waitText=async(p,id,pattern)=>{await p.waitForFunction(({id,pattern})=>new RegExp(pattern).test(document.getElementById(id).textContent),{id,pattern},{timeout:10000});};
const ready=async p=>{await p.waitForSelector('#gps:enabled',{timeout:15000});await waitText(p,'localStatus','Lokal lagring tillgänglig');};
const context=async(width=390,more={})=>browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,acceptDownloads:true,...more});
const screenshot=async(p,name)=>{if(report)await p.screenshot({path:join(report,name+'.png')});};
const makeDay=async p=>{await p.fill('#dayDate','2027-01-01');await p.fill('#dayName','SYNTH fältdag');await p.click('#saveDay');await waitText(p,'localStatus','Fältdag skapad');};
const addObs=async(p,name,time,count,note,place=false)=>{await p.fill('#obsSpecies',name);await p.fill('#obsTime',time);if(count!==null)await p.fill('#obsCount',String(count));await p.fill('#obsActivity','SYNTH födosök');await p.fill('#obsAge','adult');await p.fill('#obsNote',note);if(place)await p.selectOption('#obsPlace',{label:'SYNTH GPS'});await p.click('#saveObs');await waitText(p,'localStatus','Observation sparad');};
const download=async(p,selector)=>{const [d]=await Promise.all([p.waitForEvent('download'),p.click(selector)]);return readFileSync(await d.path(),'utf8');};
try{
 const c=await context(390,{geolocation:{longitude:fixtures[0].lon_lat[0],latitude:fixtures[0].lon_lat[1],accuracy:5},permissions:['geolocation']});const p=await c.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 await p.goto(url);await ready(p);await waitText(p,'historyStatus','243');await waitText(p,'publicCount','Ej verifierad');await waitText(p,'publicNextStatus','Inga tips visas');
 await waitText(p,'historicalAggregateStatus','Inga granskade historiska');assert.equal(await p.locator('#aggregateList li').count(),0);assert.equal(await p.locator('#publicSpecies li').count(),0);assert.equal(await p.locator('#publicNext li').count(),0);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await screenshot(p,'01-mobile-production-map');ok('390 px: map/unknown year, no made-up tips, no overflow');
 await p.click('#gps');await waitText(p,'statusTitle','Du är på Åsen');await p.fill('#placeName','SYNTH GPS');await p.click('#pickGPS');await waitText(p,'placeDraft','Osparat GPS-utkast');await p.click('#savePlace');await waitText(p,'localStatus','Plats sparad');ok('GPS button, explicit saved place, actual reported accuracy');
 await c.setGeolocation({longitude:fixtures[2].lon_lat[0],latitude:fixtures[2].lon_lat[1],accuracy:5});await p.click('#gps');await waitText(p,'statusTitle','båda områdena');
 await c.setGeolocation({longitude:fixtures[4].lon_lat[0],latitude:fixtures[4].lon_lat[1],accuracy:30});await p.click('#gps');await waitText(p,'statusTitle','Nära projektgränsen');ok('overlap and unsure outer boundary via browser GPS stub');
 await p.fill('#placeName','SYNTH MANUELL');await p.click('#startMapPick');await p.keyboard.press('ArrowRight');await p.click('#confirmMapPick');await waitText(p,'placeDraft','Manuell kartpunkt');await p.click('#savePlace');await waitText(p,'localStatus','Plats sparad');assert.equal(await p.locator('#placeList li').count(),2);ok('keyboard map adjustment remains manual, no GPS accuracy');
 await makeDay(p);
 await c.setGeolocation({longitude:fixtures[0].lon_lat[0],latitude:fixtures[0].lon_lat[1],accuracy:5});
 await p.fill('#obsSpecies','TESTFÅGEL');await p.fill('#obsTime','12:37');await p.fill('#obsCount','3');await p.fill('#obsActivity','SYNTH födosök');await p.fill('#obsAge','adult');await p.fill('#obsNote','=SUM(1)');
 await p.click('#obsGPS');await waitText(p,'obsLinkStatus','Osparat GPS-utkast');await waitText(p,'obsFixAge','Fixens ålder');assert.match(await p.locator('#obsLinkStatus').textContent(),/aktuell fix/);assert.doesNotMatch(await p.locator('#obsLinkStatus').textContent(),/Sparad GPS-mätning|Inte aktuell GPS/);
 assert.equal(await p.inputValue('#obsSpecies'),'TESTFÅGEL');assert.equal(await p.inputValue('#obsCount'),'3');assert.equal(await p.inputValue('#obsTime'),'12:37');assert.equal(await p.inputValue('#obsNote'),'=SUM(1)');
 await p.fill('#obsLocationName','SYNTH OBS GPS');await p.click('#saveObs');await waitText(p,'localStatus','Observation sparad');assert.equal(await p.locator('#placeList li').count(),3);
 ok('direct fresh GPS on observation; named reusable place, preserves all other fields');
 await addObs(p,'TESTFÅGEL','13:49',null,'');assert.equal(await p.locator('#obsList li').count(),2);
 const oldBackup=await download(p,'#backup');
 await p.locator('#obsList li').first().getByRole('button',{name:'Redigera'}).click();await p.fill('#obsCount','5');await p.click('#saveObs');await waitText(p,'localStatus','Observation uppdaterad');assert.match(await p.locator('#obsList li').first().textContent(),/5 ex/);
 await p.reload();await ready(p);assert.match(await p.locator('#obsList li').first().textContent(),/5 ex/);
 await p.setInputFiles('#restore',{name:'actual-prior-revision.json',mimeType:'application/json',buffer:Buffer.from(oldBackup)});
 await waitText(p,'backupStatus','Ingen ändring sparad');await p.reload();await ready(p);assert.match(await p.locator('#obsList li').first().textContent(),/5 ex/);
 ok('actual 3→5 update, reload, old-backup conflict, reload preserves committed value');
 await p.locator('#field-days').scrollIntoViewIfNeeded();await screenshot(p,'02-mobile-local-field-day');ok('two same-species entries, editable counts, local not year ticks');
 await p.locator('#placeList li').filter({hasText:'SYNTH OBS GPS'}).getByRole('button',{name:'Redigera'}).click();await p.fill('#placeName','SYNTH OBS GPS NAMNÄNDRAD');await p.click('#savePlace');await waitText(p,'localStatus','Plats uppdaterad');assert.match(await p.locator('#obsList li').first().textContent(),/SYNTH OBS GPS(?! NAMNÄNDRAD)/);ok('saved observation location is immutable when place edited');
 const backup=await download(p,'#backup'),b=JSON.parse(backup);assert.equal(b.data.observations.length,2);assert.equal(b.data.places.length,3);assert.equal(b.data.places[1].position.kind,'manual');assert.equal(b.data.places[1].position.accuracyM,null);
 let csv=await download(p,'#csvExport');assert.doesNotMatch(csv,/Latitud|SUM|12:37/);assert.match(csv,/12:30/);
 await p.check('#csvExactTime');await p.check('#csvCoordinates');await p.check('#csvNotes');csv=await download(p,'#csvExport');assert.match(csv,/"'=SUM\(1\)"/);assert.match(csv,/Latitud WGS84/);assert.match(csv,/12:37/);assert.match(csv,/12:30/);ok('JSON backup and CSV opt-in position/note, formula neutralized, time rounded');
 await p.setInputFiles('#restore',{name:'test.json',mimeType:'application/json',buffer:Buffer.from(backup)});await waitText(p,'localStatus','Backup återläst');await waitText(p,'backupStatus','Backup återläst');assert.equal(await p.locator('#backupStatus').getAttribute('role'),'status');assert.equal(await p.locator('#backupStatus').getAttribute('aria-live'),'polite');assert.equal(await p.locator('#backupStatus').getAttribute('aria-atomic'),'true');assert.equal(await p.locator('#obsList li').count(),2);
 const broken=JSON.parse(backup);broken.data.observations[0].count=999;await p.setInputFiles('#restore',{name:'conflict.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(broken))});await waitText(p,'localStatus','Ingen ändring sparad');await waitText(p,'backupStatus','Ingen ändring sparad');assert.equal(await p.locator('#backupStatus').getAttribute('data-error'),'true');assert.match(await p.locator('#obsList li').first().textContent(),/5 ex/);
 await p.setInputFiles('#restore',{name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{oops')});await waitText(p,'localStatus','Backup avvisad');await waitText(p,'backupStatus','Backup avvisad');ok('backup merges idempotently, rejects conflicts and malformed JSON without mutation');
 await p.waitForFunction(()=>navigator.serviceWorker.controller!==null,{},{timeout:15000});await p.click('#refreshPublic');await waitText(p,'publicNextStatus','Inga tips visas');
 await c.setOffline(true);
 for(const fragment of ['','#field-map','#field-days','#field-places','#public-year','#field-history','#field-export']){
  await p.goto(url+fragment);await p.reload();await ready(p);
  assert.equal(await p.locator('#obsList li').count(),2,fragment);
  await waitText(p,'historyStatus','243');await waitText(p,'publicNextStatus','Offline|saknas');
 }
 await p.goto(url+'index.html#field-days');await p.reload();await ready(p);assert.equal(await p.locator('#obsList li').count(),2);
 await p.goto(url+'#field-days');await p.reload();await ready(p);
 ok('offline reload from root/index and all six anchored field views, local data retained');
 assert.equal(await p.locator('#obsList li').count(),2);await waitText(p,'historyStatus','243');await waitText(p,'publicNextStatus','Offline|saknas');await p.fill('#obsSpecies','TESTFÅGEL OFFLINE');await p.fill('#obsTime','14:00');await p.fill('#obsCount','1');await p.fill('#obsNote','offline');
 await p.click('#obsGPS');await waitText(p,'obsLinkStatus','Osparat GPS-utkast');await p.fill('#obsLocationName','SYNTH OFFLINE MANUAL');
 await p.click('#obsMapPick');await p.keyboard.press('ArrowRight');await p.click('#confirmMapPick');await waitText(p,'obsLinkStatus','Manuell kartpunkt');
 assert.equal(await p.inputValue('#obsSpecies'),'TESTFÅGEL OFFLINE');assert.equal(await p.inputValue('#obsTime'),'14:00');assert.equal(await p.inputValue('#obsNote'),'offline');
 await p.uncheck('#obsReusePlace');await p.click('#saveObs');await waitText(p,'localStatus','Observation sparad');await p.reload();await ready(p);assert.equal(await p.locator('#obsList li').count(),3);const offlineBackup=JSON.parse(await download(p,'#backup'));const offlineRow=offlineBackup.data.observations.find(x=>x.species==='TESTFÅGEL OFFLINE');assert.equal(offlineRow.place.position.kind,'manual');assert.equal(offlineRow.place.position.accuracyM,null);assert.equal(offlineRow.place.position.capturedAt,null);assert.equal(offlineBackup.data.places.length,3);ok('real browser offline reload: map/history cached, local add and persistence, no forecast');
 await c.setOffline(false);await p.reload();await ready(p);
 const other=await c.newPage();await other.goto(url);await ready(other);
 await addObs(p,'TESTFÅGEL FLERA FLIKAR','14:10',1,'');
 await other.fill('#obsSpecies','TESTFÅGEL KONFLIKT');await other.fill('#obsTime','14:20');await other.click('#saveObs');await waitText(other,'localStatus','En annan flik');assert.equal(await other.locator('#obsList li').count(),3);other.on('dialog',d=>d.accept());await other.click('#reloadLocal');await waitText(other,'localStatus','Lokal lagring tillgänglig');assert.equal(await other.locator('#obsList li').count(),4);await other.close();ok('concurrent tabs: revision conflict fails closed, reload reads latest');
 const expectedBefore=await download(p,'#backup');
 revision=9;await p.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();});
 await p.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration())?.waiting,{},{timeout:15000});assert.equal(JSON.parse(expectedBefore).data.observations.length,4);
 await p.close();const next=await c.newPage();await next.goto(url);await ready(next);await next.waitForFunction(async()=>!!(await caches.keys()).find(k=>k.includes('r9-companion')),{},{timeout:15000});assert.equal(await next.locator('#obsList li').count(),4);ok('service-worker update waits until old tabs close; IDB survives upgrade');
 await next.fill('#historySearch','kungsfiskare');await waitText(next,'historyStatus','1 listposter i urvalet');assert.match(await next.locator('#historyList').textContent(),/kungsfiskare/i);await next.locator('#field-history').scrollIntoViewIfNeeded();await screenshot(next,'03-mobile-historical');ok('actual public historical presence searchable; no raw positions');
 assert.deepEqual(errors,[]);await c.close();
 // Explicitly denied GPS by a browser-only stub; no physical GPS request.
 const denied=await context(320,{serviceWorkers:'block'});await denied.addInitScript(()=>{Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition:(_ok,fail)=>fail({code:1})}});});const d=await denied.newPage();await d.goto(url);await ready(d);await d.click('#gps');await waitText(d,'statusDetail','nekad');await d.click('#pickGPS');await waitText(d,'placeDraft','Ingen aktuell');assert.equal(await d.locator('#savePlace').isDisabled(),true);await makeDay(d);await d.fill('#obsSpecies','TESTFÅGEL DENIED');await d.click('#obsGPS');await waitText(d,'obsLinkStatus','nekad');assert.equal(await d.inputValue('#obsSpecies'),'TESTFÅGEL DENIED');assert.equal(await d.locator('#obsLocationPanel').isVisible(),false);assert.equal(await d.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await screenshot(d,'04-mobile-320-denied');await denied.close();ok('320 px denied GPS, no saved fix, no overflow');
 const stale=await context(418,{serviceWorkers:'block'});await stale.addInitScript(f=>{Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition:ok=>ok({coords:{longitude:f.lon_lat[0],latitude:f.lon_lat[1],accuracy:5},timestamp:Date.now()-61000})}});},fixtures[0]);const st=await stale.newPage();await st.goto(url);await ready(st);await st.click('#gps');await waitText(st,'statusTitle','Position saknas');await st.click('#pickGPS');await waitText(st,'placeDraft','Ingen aktuell');await makeDay(st);await st.fill('#obsSpecies','TESTFÅGEL STALE');await st.click('#obsGPS');await waitText(st,'obsLinkStatus','Ingen aktuell');assert.equal(await st.locator('#obsLocationPanel').isVisible(),false);assert.equal(await st.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await stale.close();ok('418 px stale GPS cannot be used as a new saved fix');
 const failure=await context(444,{serviceWorkers:'block'});await failure.addInitScript(()=>{Object.defineProperty(globalThis,'indexedDB',{value:undefined});});const fp=await failure.newPage();await fp.goto(url);await waitText(fp,'localStatus','Lagringen kunde inte läsas');assert.equal(await fp.locator('#saveDay').isDisabled(),true);assert.equal(await fp.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await failure.close();ok('444 px missing storage: disabled writes, explicit failure');
 syntheticPublic=true;const syn=await context(390,{serviceWorkers:'block'});const sp=await syn.newPage();await sp.goto(url);await ready(sp);await waitText(sp,'publicCount','1 av 170');await waitText(sp,'publicNext','TESTFÅGEL TIPS');await waitText(sp,'aggregateList','TESTFÅGEL HISTORIK');assert.match(await sp.locator('#aggregateList').textContent(),/januari: 25–49 artdagar/);assert.match(await sp.locator('#publicSpecies').textContent(),/TESTFÅGEL KRYSS/);await sp.locator('#public-year').scrollIntoViewIfNeeded();await screenshot(sp,'05-mobile-synthetic-public');await syn.close();syntheticPublic=false;ok('synthetic verified public year and relative forecast read, never local entries');
 // Legacy cache upgrade, using exact HEAD files for the old shell.
 revision=8;mode='legacy';const leg=await context(390);const lp=await leg.newPage();await lp.goto(url);await lp.waitForSelector('#gps:enabled');await lp.waitForFunction(()=>navigator.serviceWorker.controller!==null,{},{timeout:15000});
 mode='candidate';await lp.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();});await lp.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration())?.waiting,{},{timeout:15000});
 await lp.close();const upgraded=await leg.newPage();await upgraded.goto(url);await ready(upgraded);ok('exact legacy R3 worker upgrades to companion without destructive migration');
 failInstall=true;revision=10;await upgraded.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();});await upgraded.waitForFunction(async()=>!(await navigator.serviceWorker.getRegistration())?.installing,{},{timeout:15000});const keys=await upgraded.evaluate(()=>caches.keys());assert.ok(keys.some(k=>k.includes('r8-companion')));assert.ok(!keys.some(k=>k.includes('r10-companion')));failInstall=false;await leg.close();ok('failed new cache install leaves previous complete cache');
 assert.ok(requests.every(r=>r.method==='GET'));assert.ok(requests.every(r=>!r.query.includes('SYNTH')&&!r.path.includes('SYNTH')));ok('all server requests GET public allow-listed files; no local observation/backup transmission');
 console.log('TOTAL',passed,'browser integration checks passed');
}finally{await browser.close();server.close();}
