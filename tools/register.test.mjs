import {register,match} from '../docs/register-core.mjs';
import assert from 'node:assert/strict';
const now=new Date('2027-01-02T04:00:00Z'), base={year:2027,boundaryVersion:'MASA-2027-FYRA-V1.0',status:'verified',verifiedAt:'2027-01-02T01:00:00Z'};
const a={taxonId:'1',name:'A'},b={taxonId:'2',name:'B'},d={taxonId:'3',name:'C'};
const y={...base,goal:170,species:[a,b]},o={...base,schemaVersion:1,species:[b,d]};
const get=(x,z)=>register(x,null,z,now);
const s=get(y,o);
assert.equal(s.own.size,2);assert.equal(s.other.size,2);
assert(match('both','2','',s));assert(!match('both','1','',s));
assert(match('missing','3','',s));assert(!match('missing','2','',s));
assert(!match('missing','3','',get(null,o)));
assert(!get(null,null).known);assert(!get(null,null).full);
for(const bad of [{year:2026},{boundaryVersion:'wrong'},{verifiedAt:'2027-01-03T00:00:00Z'},{species:[a,a]},{species:[{...a,reporter:'x'}]},{status:'unverified'}]){
 assert(!get({...y,...bad},o).full);assert(!get(y,{...o,...bad}).known)
}
const f={year:2027,boundaryVersion:base.boundaryVersion,schemaVersion:1,status:'ready',finds:[{id:'a',...a,date:'2027-01-01',order:1,yearFirst:true,verified:true,visibility:'public',positionApproved:false,publicMapPoint:null,municipality:'',zones:[]}]};
const one=register(null,f,o,now);assert(one.own.has('1'));assert(!one.full);assert(!match('missing','3','',one));
f.finds[0].yearFirst=false;assert.equal(register(null,f,o,now).own.size,0);
console.log('Register OK');
