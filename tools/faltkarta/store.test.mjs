// Mock the IndexedDB request/transaction events, not a real browser storage test.
// A genuine Chrome reload regression is separately in browser.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyStore,mergeBackup} from '../../docs/faltkarta/field-core.mjs';
import {readLocal,mutateLocal} from '../../docs/faltkarta/field-store.mjs';
function fakeDB(initial){
 let persisted=structuredClone(initial),hold=false,finish=null;
 return {
  holdCommit(){hold=true;},
  releaseCommit(){hold=false;const f=finish;finish=null;f?.();},
  current(){return structuredClone(persisted);},
  transaction(_name,mode){
    let next,aborted=false;
    const tx={objectStore(){return {
      get(){const request={};queueMicrotask(()=>{
        request.result=structuredClone(persisted);request.onsuccess?.();
        if(mode==='readwrite'&&!aborted){
          const complete=()=>{if(!aborted){persisted=structuredClone(next);tx.oncomplete?.();}};
          if(hold)finish=complete;else queueMicrotask(complete);
        }
      });return request;},
      put(v){next=structuredClone(v);}
    };},abort(){aborted=true;queueMicrotask(()=>tx.onabort?.());}};
    return tx;
  }
 };
}
function start(){
 const s=emptyStore();s.days=[{id:'d',date:'2027-01-01',name:'SYNTH'}];s.observations=[{id:'o',dayId:'d',species:'TESTFÅGEL',taxonId:null,time:'12:37',count:3,activity:'',age:'',note:'',place:null}];return s;
}
test('transaction resolves only on commit, reload sees 5, actual older backup conflict leaves 5',async()=>{
 const old=start(),db=fakeDB(old);db.holdCommit();
 let resolved=false;const write=mutateLocal(db,s=>{s.observations[0].count=5;return s;},0).then(s=>{resolved=true;return s;});
 await new Promise(r=>setImmediate(r));assert.equal(resolved,false);assert.equal(db.current().observations[0].count,3);
 db.releaseCommit();const saved=await write;assert.equal(saved.revision,1);
 const reload=await readLocal(db);assert.equal(reload.observations[0].count,5);
 await assert.rejects(mutateLocal(db,s=>mergeBackup(s,old),reload.revision),/annan version/);
 assert.equal((await readLocal(db)).observations[0].count,5);assert.equal(db.current().revision,1);
});
test('same backup is idempotent content, stale concurrent revision aborts without write',async()=>{
 const db=fakeDB(start()),snapshot=await readLocal(db);
 const s=await mutateLocal(db,x=>mergeBackup(x,snapshot),0);assert.equal(s.observations.length,1);assert.equal(s.revision,1);
 await assert.rejects(mutateLocal(db,x=>{x.observations[0].count=999;return x;},0),/En annan flik/);
 assert.equal((await readLocal(db)).observations[0].count,3);assert.equal(db.current().revision,1);
});
