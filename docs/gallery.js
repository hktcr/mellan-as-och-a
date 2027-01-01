(async()=>{
'use strict';
const data=await fetch('../data/gallery.json').then(r=>r.json());
const $=id=>document.getElementById(id),grid=$('g-grid'),dialog=$('g-dialog'),map=$('g-map'),pins=$('g-pins'),selection=$('g-selection'),ns='http://www.w3.org/2000/svg';
const alt=r=>r.caption||r.title, asset=(r,thumb=false)=>'../assets/gallery/'+r.id+(thumb?'-thumb':'')+'.webp';
let order=[],selected=[],index=0,board=false,timer=null,drag=null,region=null,mode='lighttable',lastFocus=null;
function shuffle(a){a=[...a];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
function node(type,t,p){const e=document.createElement(type);if(t)e.textContent=t;if(p)p.append(e);return e}
const menu=$('g-filter-menu'),query=$('g-query'),summary=menu.querySelector('summary');
function dismiss(){menu.open=false;summary.focus({preventScroll:true})}
$('g-done').onclick=dismiss;
menu.addEventListener('keydown',e=>{if(e.key==='Escape'&&menu.open){e.preventDefault();dismiss()}else if(e.key==='Enter'&&e.target===query){e.preventDefault();dismiss()}});
document.addEventListener('click',e=>{if(menu.open&&!menu.contains(e.target))menu.open=false});
document.addEventListener('focusin',e=>{if(menu.open&&!menu.contains(e.target))menu.open=false});
query.addEventListener('input',updateOrder);
function updateOrder(){const terms=query.value.trim().toLocaleLowerCase('sv').split(/\s+/).filter(Boolean);const f=$('g-species').value,m=$('g-month').value,y=$('g-year').value;let pool=data.filter(r=>(!y||String(r.projectYear)===y)&&(!f||r.species.includes(f))&&(!m||r.month===m));if(terms.length)pool=pool.filter(r=>{const text=[r.title,r.caption,r.dateLabel,...r.species].join(' ').toLocaleLowerCase('sv');return terms.every(term=>text.includes(term))});
$('g-summary').textContent=(terms.length||f||m||y||region)?' · '+pool.length+' av '+data.length:'';
$('g-clear-map').hidden=!region;
if(region)pool=pool.filter(r=>r.points.some(([x,y])=>x>=region[0]&&x<=region[2]&&y>=region[1]&&y<=region[3]));if(region)$('g-summary').textContent=' · '+pool.length+' av '+data.length;order=$('g-order').value==='shuffle'?shuffle(pool):pool.sort((a,b)=>b.sortDate.localeCompare(a.sortDate)||a.group.localeCompare(b.group));render()}
function card(r,p){const b=node('button','',p);b.type='button';b.className='g-card';const im=node('img','',b);im.src=asset(r,true);im.alt=alt(r);im.loading='lazy';const d=node('div','',b);node('strong',r.title,d);node('small',r.dateLabel||r.month,d);b.addEventListener('click',()=>open(r.id));return b}
function render(){grid.replaceChildren();grid.classList.toggle('board',board);let groups=new Map();if(board){for(const r of order){if(!groups.has(r.group))groups.set(r.group,[]);groups.get(r.group).push(r)}for(const r of groups.values()){const block=node('section','',grid);block.className='g-group';node('h3',r[0].title,block);const row=node('div','',block);row.className='g-grid';r.forEach(x=>card(x,row))}}else order.forEach(r=>card(r,grid));$('g-count').textContent=order.length+' av '+data.length+' bilder';$('g-board').setAttribute('aria-pressed',String(board));$('g-slideshow').disabled=!order.length;
pins.replaceChildren();for(const r of order)for(const [x,y] of r.points){const c=document.createElementNS(ns,'circle');c.setAttribute('cx',x);c.setAttribute('cy',y);c.setAttribute('r','6.5');c.setAttribute('fill','#b25e33');c.setAttribute('stroke','white');c.setAttribute('stroke-width','2');c.setAttribute('role','button');c.setAttribute('tabindex','0');c.setAttribute('aria-label',r.title);const t=document.createElementNS(ns,'title');t.textContent=r.title;c.append(t);c.addEventListener('click',e=>{e.stopPropagation();open(r.id)});c.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open(r.id)}});pins.append(c)}
if(!order.length)node('p','Inga bilder i detta urval.',grid);window.__masaGalleryRecords=[...order];window.MasaLighttable?.setRecords(order)
}
function show(){if(!selected.length)return;const r=selected[index];$('g-full').src=asset(r);$('g-full').alt=alt(r);$('g-title').textContent=r.title;$('g-caption').textContent=r.caption||'';$('g-date').textContent=(r.dateLabel||'');$('g-date').title=r.dateSource||'';$('g-source').hidden=!r.source;if(r.source)$('g-source').href=r.source;else $('g-source').removeAttribute('href');$('g-light-count').textContent=(index+1)+' / '+selected.length;$('g-prev').disabled=index===0;$('g-next').disabled=index===selected.length-1}
function open(id,play=false){if(!order.length)return;lastFocus=document.activeElement;selected=[...order];index=Math.max(0,selected.findIndex(r=>r.id===id));show();dialog.showModal();if(play)start()}
window.addEventListener('gallery:open',e=>open(e.detail));
dialog.addEventListener('click',e=>{if(e.target===dialog||e.target.classList.contains('g-light'))dialog.close()});
let touch;
dialog.addEventListener('touchstart',e=>{touch=e.touches.length===1?e.touches[0]:null},{passive:true});
dialog.addEventListener('touchend',e=>{if(!touch)return;const t=e.changedTouches[0],dx=t.clientX-touch.clientX,dy=t.clientY-touch.clientY;touch=null;if(Math.abs(dx)>55&&Math.abs(dx)>2*Math.abs(dy))next(dx<0?1:-1)},{passive:true});
function stop(){if(timer){clearInterval(timer);timer=null}$('g-play').textContent='▶ Spela bildspel'}
function start(){stop();$('g-play').textContent='Ⅱ Pausa';timer=setInterval(()=>{if(index+1>=selected.length){stop();return}index++;show()},Number($('g-speed').value))}
function next(n){if(index+n>=0&&index+n<selected.length){index+=n;show()}}
$('g-prev').onclick=()=>next(-1);$('g-next').onclick=()=>next(1);$('g-sclose').onclick=()=>dialog.close();$('g-play').onclick=()=>timer?stop():start();$('g-speed').onchange=()=>{if(timer)start()};$('g-fullscreen').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen?.();dialog.addEventListener('close',()=>{stop();if(document.fullscreenElement===document.documentElement)document.exitFullscreen();lastFocus?.focus({preventScroll:true})});dialog.addEventListener('keydown',e=>{if(e.target.tagName==='SELECT')return;if(e.key==='ArrowLeft')next(-1);if(e.key==='ArrowRight')next(1);if(e.key===' '&&!['BUTTON','SELECT'].includes(document.activeElement.tagName)){e.preventDefault();timer?stop():start()}});
$('g-slideshow').onclick=()=>{dismiss();open(order[0]?.id,true)};$('g-board').onclick=()=>{board=!board;render()};
for(const id of ['g-year','g-species','g-month','g-order'])$(id).onchange=updateOrder;
$('g-reset').onclick=()=>{query.value='';$('g-year').value='';$('g-species').value='';$('g-month').value='';region=null;selection.setAttribute('hidden','');updateOrder()};
$('g-clear-map').onclick=()=>{region=null;selection.setAttribute('hidden','');updateOrder()};
for(const b of document.querySelectorAll('[data-gview]'))b.onclick=()=>{mode=b.dataset.gview;$('g-modes').hidden=mode!=='lighttable';document.querySelector('.g-map').hidden=mode!=='map';grid.hidden=mode==='lighttable';$('g-simple-tools').classList.toggle('lt-only',mode==='lighttable');window.MasaLighttable?.setVisible(mode==='lighttable');for(const el of document.querySelectorAll('[data-gview]')){el.classList.toggle('selected',el===b);el.setAttribute('aria-pressed',String(el===b))}};
function coord(e){const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(map.getScreenCTM().inverse());return [Math.max(0,Math.min(900,p.x)),Math.max(0,Math.min(600,p.y))]}
map.addEventListener('pointerdown',e=>{if(e.target.closest('circle'))return;drag=coord(e);map.setPointerCapture(e.pointerId)});
map.addEventListener('pointermove',e=>{if(!drag)return;const [x,y]=coord(e);const x0=Math.min(drag[0],x),x1=Math.max(drag[0],x),y0=Math.min(drag[1],y),y1=Math.max(drag[1],y);selection.removeAttribute('hidden');for(const [k,v] of Object.entries({x:x0,y:y0,width:x1-x0,height:y1-y0}))selection.setAttribute(k,v)});
map.addEventListener('pointerup',e=>{if(!drag)return;let [x,y]=coord(e);if(Math.abs(x-drag[0])>5&&Math.abs(y-drag[1])>5)region=[Math.min(drag[0],x),Math.min(drag[1],y),Math.max(drag[0],x),Math.max(drag[1],y)];else{region=null;selection.setAttribute('hidden','')}drag=null;updateOrder()});
$('g-simple-tools').classList.add('lt-only');updateOrder()
})().catch(err=>{document.querySelector('#g-count').textContent='Bildgalleriet kunde inte läsas.';console.error('Gallery initialization failed',err)});
