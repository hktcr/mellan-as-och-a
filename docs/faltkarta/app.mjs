import {classify,project} from './geo.mjs';
import {captureGPS,manualPosition} from './field-core.mjs';
import {mountCompanion} from './field-companion.mjs';
const $=id=>document.getElementById(id);
const canvas=$('map'),ctx=canvas.getContext('2d',{alpha:false}),viewport=$('mapViewport');
let data,fixtures,paths,terrain=null,fix=null,lastResult=null,simulation=false,requesting=false,loadError=false,ready=false,requestId=0;
let width=1,height=1,dpr=1,cx=0,cy=0,zoom=.01,fitZoom=.01,raf=0,manualView=false;
let installPrompt=null, savedPlace=null, pendingGPSReject=null;
const COL={ink:'#203c31',as:'#357a55',a:'#b98632',water:'#217ead'};
const pathOf=(polygons)=>{const p=new Path2D();for(const poly of polygons)for(const ring of poly){if(!ring.length)continue;p.moveTo(...ring[0]);for(let i=1;i<ring.length;i++)p.lineTo(...ring[i]);p.closePath();}return p;};
const linesOf=(lines,close=false)=>{const p=new Path2D();for(const ring of lines){if(!ring.length)continue;p.moveTo(...ring[0]);for(let i=1;i<ring.length;i++)p.lineTo(...ring[i]);if(close)p.closePath();}return p;};
function buildPaths(){
 paths={as:pathOf(data.zones.as),a:pathOf(data.zones.a),both:pathOf(data.zones.overlap),middle:pathOf(data.zones.middle),union:pathOf(data.zones.union),mun:pathOf(data.municipalities.flatMap(x=>x.polygons)),ronne:linesOf(data.ronne),rivers:linesOf(data.rivers),streams:linesOf(data.streams),lakes:linesOf(data.lakes,true)};
}
function frame(bounds,margin=18){const [x0,x1,y0,y1]=bounds;cx=(x0+x1)/2;cy=(y0+y1)/2;zoom=Math.min((width-2*margin)/(x1-x0),(height-2*margin)/(y1-y0));zoom=Math.max(.001,zoom);scheduleDraw();}
function fitAll(){if(!data)return;manualView=false;frame(data.initial_view,20);fitZoom=zoom;$('mapCaption').textContent='Hela projektet';}
function screen(x,y){return [(x-cx)*zoom+width/2,(cy-y)*zoom+height/2];}
function world(sx,sy){return [cx+(sx-width/2)/zoom,cy-(sy-height/2)/zoom];}
function drawStroke(path,color,pixels){ctx.strokeStyle=color;ctx.lineWidth=pixels/zoom;ctx.stroke(path);}
function drawFill(path,color){ctx.fillStyle=color;ctx.fill(path,'evenodd');}
function scheduleDraw(){if(!raf)raf=requestAnimationFrame(()=>{raf=0;draw();});}
function fitPosition(detail=false){
 const p=lastResult?.point;if(!p){fitAll();return;}
 const [x,y]=p;
 if(detail){manualView=true;cx=x;cy=y;zoom=Math.max(fitZoom*2.7,.035);zoom=Math.min(zoom,.6);$('mapCaption').textContent='Nära din position';scheduleDraw();return;}
 const [sx,sy]=screen(x,y);
 if(sx>24&&sx<width-24&&sy>24&&sy<height-24){$('mapCaption').textContent='Position i kartan';scheduleDraw();return;}
 const b=data.initial_view;
 frame([Math.min(b[0],x-1000),Math.max(b[1],x+1000),Math.min(b[2],y-1000),Math.max(b[3],y+1000)],22);
 $('mapCaption').textContent='Området och din position';
}
function draw(){
 if(!ready||!data||!paths)return;
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle='#e7eae3';ctx.fillRect(0,0,width,height);
 const [x0,x1,y0,y1]=data.terrain_extent;
 if(terrain?.complete&&terrain.naturalWidth){const top=screen(x0,y1),bottom=screen(x1,y0);ctx.drawImage(terrain,top[0],top[1],bottom[0]-top[0],bottom[1]-top[1]);}
 ctx.setTransform(dpr*zoom,0,0,-dpr*zoom,dpr*(width/2-cx*zoom),dpr*(height/2+cy*zoom));ctx.lineJoin='round';ctx.lineCap='round';
 drawFill(paths.middle,'#89789873');drawFill(paths.as,'#39845789');drawFill(paths.a,'#e7b95388');drawFill(paths.both,'#426b45a6');
 if(zoom>.009)drawStroke(paths.streams,'#5d9bb8a3',.65);
 drawStroke(paths.rivers,'#4e98bc',Math.max(.7,Math.min(1.7,zoom*70)));
 drawFill(paths.lakes,'#69b1d6');drawStroke(paths.lakes,'#3986b2',.55);
 drawStroke(paths.middle,'#766585',.7);drawStroke(paths.as,'#276441',1.0);drawStroke(paths.a,'#aa7629',1.1);drawStroke(paths.both,'#3b5f40',1);
 drawStroke(paths.ronne,'#f3fbffdb',2.8);drawStroke(paths.ronne,'#08699d',1.7);
 drawStroke(paths.mun,'#fffcf1ec',2.0);drawStroke(paths.mun,'#5b7462',1.0);
 drawStroke(paths.union,'#263f2f',1.5);
 ctx.setTransform(dpr,0,0,dpr,0,0);
 // Labels are placed in screen space, avoiding collisions with higher-value towns.
 const labels=[];const major=['Åstorp','Kvidinge','Klippan','Ljungbyhed','Röstånga','Bjuv','Kågeröd','Svalöv','Hyllinge','Ängelholm','Perstorp'];
 const sorted=[...data.towns].sort((a,b)=>(major.indexOf(a[0])<0?99:major.indexOf(a[0]))-(major.indexOf(b[0])<0?99:major.indexOf(b[0])));
 for(const [name,x,y] of sorted){
   if(zoom<.013&&!major.includes(name))continue;
   const [px,py]=screen(x,y);if(px<5||px>width-5||py<8||py>height-9)continue;
   const font=width<450?10.7:12.5;ctx.font=(major.includes(name)?'650 ':'500 ')+font+'px system-ui';
   const tw=ctx.measureText(name).width;let placed=false;
   for(const [dx,dy] of [[5,-7],[5,11],[-tw-5,-7],[-tw-5,11]]){
    const box=[px+dx-2,py+dy-font,px+dx+tw+2,py+dy+4];
    if(box[0]<2||box[2]>width-2||box[1]<2||box[3]>height-2||labels.some(b=>!(box[2]<b[0]||box[0]>b[2]||box[3]<b[1]||box[1]>b[3])))continue;
    ctx.strokeStyle='#fcfbf2e8';ctx.lineWidth=3.0;ctx.strokeText(name,px+dx,py+dy);ctx.fillStyle=COL.ink;ctx.fillText(name,px+dx,py+dy);labels.push(box);placed=true;break;
   }
   if(placed){ctx.beginPath();ctx.arc(px,py,2.1,0,Math.PI*2);ctx.fillStyle='#3b5745';ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=.6;ctx.stroke();}
 }
 // Show live accuracy ring and a position marker larger than the ring at overview scale.
 if(lastResult?.point&&fix){
   const [px,py]=screen(...lastResult.point);
   const stale=Date.now()-fix.timestamp>60000&&!simulation;
   if(Number.isFinite(px)&&Number.isFinite(py)){
    const radius=Math.min(Math.max(0,fix.accuracy*zoom),20000);
    ctx.beginPath();ctx.arc(px,py,Math.max(radius,.5),0,Math.PI*2);
    ctx.fillStyle=stale?'#77777724':'#168ece2b';ctx.fill();ctx.strokeStyle=stale?'#6c777b':'#087fc8';ctx.lineWidth=1.6;ctx.stroke();
    ctx.beginPath();ctx.arc(px,py,9.5,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill();
    ctx.beginPath();ctx.arc(px,py,6.8,0,Math.PI*2);ctx.fillStyle=stale?'#7b8690':simulation?'#355a94':'#126fac';ctx.fill();ctx.strokeStyle='#103a5b88';ctx.lineWidth=.8;ctx.stroke();
    if(simulation){ctx.font='700 11px system-ui';ctx.lineWidth=3;ctx.strokeStyle='#fff';ctx.strokeText('TEST',px+12,py+4);ctx.fillStyle='#274578';ctx.fillText('TEST',px+12,py+4);}
   }
 }
 if(savedPlace){
   const p=project(savedPlace.lon,savedPlace.lat);if(p){const [px,py]=screen(...p);
     ctx.beginPath();ctx.moveTo(px,py-9);ctx.lineTo(px+9,py);ctx.lineTo(px,py+9);ctx.lineTo(px-9,py);ctx.closePath();ctx.fillStyle='#a34c25';ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.stroke();
     ctx.font='700 11px system-ui';ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.strokeText('PLATS',px+13,py+4);ctx.fillStyle='#843c20';ctx.fillText('PLATS',px+13,py+4);
   }
 }
 const target=80/zoom;const pow=10**Math.floor(Math.log10(target));let step=pow;for(const m of [1,2,5,10]){if(m*pow<=target)step=m*pow;}
 $('scaleBar').style.width=Math.max(15,Math.round(step*zoom))+'px';$('scaleLabel').textContent=step>=1000?(step/1000).toLocaleString('sv-SE')+' km':Math.round(step)+' m';
}
function resize(){const rect=viewport.getBoundingClientRect();const oldWidth=width,oldHeight=height;width=Math.max(1,rect.width);height=Math.max(1,rect.height);dpr=Math.min(window.devicePixelRatio||1,2.5);canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);if(ready&&(!manualView||oldWidth<10||oldHeight<10)){fitAll();if(fix&&lastResult?.point)fitPosition(false);}scheduleDraw();}
new ResizeObserver(resize).observe(viewport);
function changeZoom(factor,sx=width/2,sy=height/2){if(!ready)return;const [wx,wy]=world(sx,sy),next=Math.max(Math.min(zoom*factor,1.8),Math.min(fitZoom*.45,.003));if(next===zoom)return;zoom=next;cx=wx-(sx-width/2)/zoom;cy=wy+(sy-height/2)/zoom;manualView=true;$('mapCaption').textContent='Utforskar kartan';scheduleDraw();}
canvas.addEventListener('keydown',e=>{if(!ready)return;const step=36/zoom;if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','-','='].includes(e.key)){e.preventDefault();manualView=true;if(e.key==='ArrowLeft')cx-=step;if(e.key==='ArrowRight')cx+=step;if(e.key==='ArrowUp')cy+=step;if(e.key==='ArrowDown')cy-=step;if(e.key==='+'||e.key==='=')changeZoom(1.6);if(e.key==='-')changeZoom(1/1.6);scheduleDraw();}});
$('zoomIn').onclick=()=>changeZoom(1.6);$('zoomOut').onclick=()=>changeZoom(1/1.6);$('whole').onclick=fitAll;$('recenter').onclick=()=>fitPosition(true);
canvas.addEventListener('wheel',e=>{if(!ready)return;e.preventDefault();const r=canvas.getBoundingClientRect();changeZoom(Math.exp(-e.deltaY*.0015),e.clientX-r.left,e.clientY-r.top);},{passive:false});
const pointers=new Map();
function local(e){const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];}
canvas.addEventListener('pointerdown',e=>{if(!ready)return;canvas.setPointerCapture?.(e.pointerId);pointers.set(e.pointerId,local(e));});
canvas.addEventListener('pointermove',e=>{if(!pointers.has(e.pointerId))return;const old=pointers.get(e.pointerId),pos=local(e);
 if(pointers.size===1){cx-=(pos[0]-old[0])/zoom;cy+=(pos[1]-old[1])/zoom;manualView=true;$('mapCaption').textContent='Utforskar kartan';}
 else if(pointers.size===2){const other=[...pointers.entries()].find(([id])=>id!==e.pointerId)[1];const d1=Math.hypot(old[0]-other[0],old[1]-other[1]),d2=Math.hypot(pos[0]-other[0],pos[1]-other[1]);const mid1=[(old[0]+other[0])/2,(old[1]+other[1])/2],mid2=[(pos[0]+other[0])/2,(pos[1]+other[1])/2];if(d1>5&&d2>5){changeZoom(d2/d1,mid1[0],mid1[1]);cx-=(mid2[0]-mid1[0])/zoom;cy+=(mid2[1]-mid1[1])/zoom;}}
 pointers.set(e.pointerId,pos);scheduleDraw();
});
for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,e=>pointers.delete(e.pointerId));
const states={
 idle:['⌖','POSITION','Redo att hitta dig','Tryck på knappen så kontrollerar vi var du är.'],
 loading:['⌖','GPS','Söker aktuell position…','Tillåt plats på telefonen om den frågar.'],
 as:['✓','INOM PROJEKTOMRÅDET','Du är på Åsen','Söderåsen · området är markerat grönt.'],
 a:['✓','INOM PROJEKTOMRÅDET','Du är vid Ån','Rönneådalen · området är markerat i guld.'],
 both:['✓','INOM PROJEKTOMRÅDET','Du är i båda områdena','Söderåsen och Rönneådalen överlappar här.'],
 middle:['✓','INOM PROJEKTOMRÅDET','Du är i mellanzonen','Landskapet mellan Åsen och Ån. Fynd räknas i projektets total.'],
 outside:['×','UTANFÖR PROJEKTOMRÅDET','Du är utanför','Din position ligger utanför det fastställda projektområdet.'],
 uncertain:['?','GRÄNSEN ÄR OSÄKER','Nära projektgränsen','GPS-osäkerheten kan korsa gränsen. Försök igen.'],
 category:['?','INOM PROJEKTOMRÅDET','Delområde är osäkert','Du är inom unionen, men delgränsen är nära.'],
 unknown:['?','POSITION OKÄND','Position saknas','Tryck igen för att hämta en ny position.']
};
function distText(v){if(v==null||!Number.isFinite(v))return null;if(v>=1000)return (v/1000).toLocaleString('sv-SE',{maximumFractionDigits:1})+' km';return (Math.round(v/10)*10).toLocaleString('sv-SE')+' m';}
function renderStatus(name,detail=null,meta=false){
 const st=states[name]||states.unknown;$('statusCard').dataset.state=name;$('statusIcon').textContent=st[0];$('statusKicker').textContent=(simulation?'TESTPOSITION · ':'')+st[1];$('statusTitle').textContent=st[2];$('statusDetail').textContent=detail||st[3];$('statusMeta').hidden=!meta;
 if(meta&&fix){$('accuracy').textContent='± '+Math.round(fix.accuracy)+' m';const sec=Math.max(0,Math.floor((Date.now()-fix.timestamp)/1000));$('fixAge').textContent=simulation?'Simulerad':sec<10?'Nyss':sec+' s sedan';}
}
function setFix(f,isDemo){
 fix=f;simulation=isDemo;requesting=false;lastResult=classify(f,data.zones,Date.now(),30,isDemo);
 const code=lastResult.status,dist=distText(lastResult.distance);
 let detail=states[code]?.[3]||states.unknown[3];
 if(code==='outside'&&lastResult.far)detail='Du befinner dig långt från projektområdet.';
 else if(dist&&code!=='unknown')detail+=' Till projektgränsen: ca '+dist+'.';
 renderStatus(code,detail,code!=='unknown');$('gps').disabled=false;$('gpsLabel').textContent='Visa min position';$('recenter').disabled=!lastResult.point;
 if(lastResult.point)fitPosition(false);else fitAll();scheduleDraw();
}
function cancelGPSRequest(){if(pendingGPSReject){pendingGPSReject(Error('GPS-begäran avbruten.'));pendingGPSReject=null;}}
function resetPosition(){cancelGPSRequest();requestId++;fix=null;lastResult=null;simulation=false;requesting=false;$('gps').disabled=!ready;$('gpsLabel').textContent='Visa min position';$('recenter').disabled=true;renderStatus('idle');fitAll();}
function gpsError(message){fix=null;lastResult=null;simulation=false;requesting=false;$('gps').disabled=!ready;$('gpsLabel').textContent='Försök igen';$('recenter').disabled=true;renderStatus('unknown',message);scheduleDraw();}
function requestGPSPosition(){
 if(!ready||requesting)return Promise.reject(Error('Kartan eller GPS är redan upptagen.'));
 return new Promise((resolve,reject)=>{
  simulation=false;fix=null;lastResult=null;requesting=true;const id=++requestId;pendingGPSReject=reject;
  $('gps').disabled=true;$('gpsLabel').textContent='Söker GPS…';$('recenter').disabled=true;renderStatus('loading');scheduleDraw();
  const fail=msg=>{if(id!==requestId)return;pendingGPSReject=null;gpsError(msg);reject(Error(msg));};
  if(!window.isSecureContext||!navigator.geolocation){fail('Platsåtkomst saknas här. Öppna sidan direkt i Chrome via den säkra länken.');return;}
  try{
   navigator.geolocation.getCurrentPosition(pos=>{
     if(id!==requestId)return;pendingGPSReject=null;
     try{
       setFix({lon:pos.coords.longitude,lat:pos.coords.latitude,accuracy:pos.coords.accuracy,timestamp:pos.timestamp},false);
       resolve(captureGPS(fix,data.zones,Date.now(),false));
     }catch(e){if(requesting)gpsError('GPS lämnade ogiltiga uppgifter. Mät igen.');reject(e);}
   },err=>fail(err.code===1?'Platsbehörighet nekad. Tillåt plats i webbläsaren och försök igen.':err.code===2?'GPS kunde inte bestämma din position. Prova på en öppen plats.':'Det tog för lång tid att få en position. Försök igen.'),{enableHighAccuracy:true,maximumAge:0,timeout:18000});
  }catch{fail('Platsåtkomst är inte tillåten i denna webbläsarvy. Öppna länken i Chrome.');}
 });
}
$('gps').onclick=()=>requestGPSPosition().catch(()=>{});

setInterval(()=>{if(!fix||simulation||requesting)return;
 if(Date.now()-fix.timestamp>60000){if($('statusCard').dataset.state!=='unknown'){renderStatus('unknown','Den senast visade positionen är äldre än 1 minut. Mät igen.',true);$('gpsLabel').textContent='Mät position igen';scheduleDraw();}else $('fixAge').textContent='Inaktuell';}
 else $('fixAge').textContent=Math.floor((Date.now()-fix.timestamp)/1000)+' s sedan';
},1000);
const info=$('infoDialog');$('openInfo').onclick=()=>info.showModal();$('closeInfo').onclick=()=>info.close();$('clearPosition').onclick=()=>{resetPosition();info.close();};document.querySelectorAll('[data-demo]').forEach(btn=>btn.onclick=()=>{if(!ready||!fixtures)return;cancelGPSRequest();requestId++;const c=fixtures.cases[Number(btn.dataset.demo)];fitAll();setFix({lon:c.lon_lat[0],lat:c.lon_lat[1],accuracy:c.accuracy_m,timestamp:Date.now()},true);info.close();});
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;$('install').hidden=false;});
$('install').onclick=async()=>{if(!installPrompt)return;installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;$('install').hidden=true;};
window.addEventListener('appinstalled',()=>$('install').hidden=true);
const companion=mountCompanion({
 zones:()=>data?.zones,
 requestGPS:requestGPSPosition,
 cancelGPS:()=>{if(requesting){cancelGPSRequest();requestId++;gpsError('GPS-begäran avbruten.');}},
 captureGPS:()=>{if(!ready||requesting)throw Error('Kartan eller GPS är inte redo.');return captureGPS(fix,data.zones,Date.now(),simulation);},
 captureManual:()=>{if(!ready)throw Error('Kartan är inte tillgänglig.');return manualPosition(cx,cy);},
 showPlace:(p,center=false)=>{savedPlace=p;if(p&&center&&ready){const xy=project(p.lon,p.lat);if(xy){[cx,cy]=xy;zoom=Math.max(fitZoom*2.7,.035);manualView=true;$('mapCaption').textContent='Sparad plats – inte aktuell GPS';}}scheduleDraw();},
 pickMode:on=>{$('placeReticle').hidden=!on;$('pickToolbar').hidden=!on;if(on)$('mapCaption').textContent='Välj manuell kartpunkt';}
});
async function init(){
 try{
   const [a,b]=await Promise.all([fetch('./map-data.json'),fetch('./testfall-v1.json')]);if(!a.ok||!b.ok)throw Error('Kartdata ej tillgänglig');
   [data,fixtures]=await Promise.all([a.json(),b.json()]);
   if(data.version!=='MASA-2027-FYRA-V1.0'||data.source_sha256!=='a9097fc647d61d6dae55242d8b055d3e0068d44aea108de349939061c7824847')throw Error('Okänd kartversion');
   buildPaths();terrain=new Image();terrain.onload=scheduleDraw;terrain.src='./terrain.webp';ready=true;resize();fitAll();$('mapLoading').hidden=true;$('gps').disabled=false;companion.mapReady();
 }catch(e){loadError=true;$('mapLoading').textContent='Kartan kunde inte läsas. Ladda om sidan.';renderStatus('unknown','Kartdata saknas. Prova att ladda om sidan.');}
 if('serviceWorker' in navigator&&window.isSecureContext){
   try{const registration=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});$('offlineInfo').textContent='Offlinecache för kartan förbereds. Första gången behövs internet.';const notice=()=>{$('offlineInfo').textContent=registration.waiting?'Ny appversion redo. Spara och säkerhetskopiera lokala noteringar, stäng alla fältkartflikar och öppna igen.':'Kartans statiska filer är cachelagda. Lokala fynd finns separat i IndexedDB. GPS kan behöva längre tid utan internet.';};navigator.serviceWorker.ready.then(notice);registration.addEventListener('updatefound',()=>registration.installing?.addEventListener('statechange',()=>{if(registration.waiting)notice();}));if(registration.waiting)notice();}catch{$('offlineInfo').textContent='Offlineläge stöds inte i denna vy. Använd kartan med internet.';}
 }else $('offlineInfo').textContent='Offlinecache stöds inte i denna webbläsarvy.';
}
init();
