import {yearProgress,BOUNDARY} from './year-card.mjs';
import {validatePublicFinds} from './observation-core.mjs';
const date=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm'}).format(new Date(t));
export function register(year,finds,others,now=new Date()){
 const y=yearProgress(year,now),full=y.state==='verified';
 const own=new Map(y.species.map(r=>[r.taxonId,r.name]));
 let individual=false;
 if(!full&&finds)try{
   const f=validatePublicFinds(finds);
   if(f.status==='ready'&&f.rows.every(r=>r.date<=date(now))){
     for(const r of f.rows)if(r.yearFirst)own.set(r.taxonId,r.name);
     individual=own.size>0;
   }
 }catch{}
 // A distinct reporter must have been established upstream. No inference from observer or missing own cross.
 const valid=others&&Object.keys(others).sort().join(',')==='boundaryVersion,schemaVersion,species,status,verifiedAt,year'&&others.schemaVersion===1&&others.boundaryVersion===BOUNDARY&&others.year===2027;
 const other=valid?yearProgress({year:2027,goal:170,boundaryVersion:BOUNDARY,status:others.status,verifiedAt:others.verifiedAt,species:others.species},now):null;
 const known=other?.state==='verified';
 return {own,full,individual,other:new Map((other?.species||[]).map(r=>[r.taxonId,r.name])),known,ownAt:full?date(y.verifiedAt):null,otherAt:known?date(other.verifiedAt):null};
}
export function match(key,id,old,r){
 switch(key){
 case 'own':return r.own.has(id);
 case 'other':return r.other.has(id);
 case 'both':return r.own.has(id)&&r.other.has(id);
 case 'missing':return r.full&&r.other.has(id)&&!r.own.has(id);
 default:return key==='all'||key===old;
 }
}
