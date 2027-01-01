// IndexedDB, transactional single-state record; no cache, remote sync, or destructive migration.
import {emptyStore,validateStore} from './field-core.mjs';
const DB='masa-field-companion', STORE='local', KEY='state';
export function openLocal(){
 return new Promise((resolve,reject)=>{
  if(!globalThis.indexedDB){reject(Error('Lokal lagring stöds inte.'));return;}
  const req=indexedDB.open(DB,1);
  req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE);};
  req.onerror=()=>reject(req.error||Error('Lokal lagring kunde inte öppnas.'));
  req.onblocked=()=>reject(Error('Stäng andra fältkartflikar och öppna igen.'));
  req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>db.close();resolve(db);};
 });
}
export function readLocal(db){
 return new Promise((resolve,reject)=>{
  let tx;try{tx=db.transaction(STORE,'readonly');}catch(e){reject(e);return;}
  const req=tx.objectStore(STORE).get(KEY);
  req.onerror=()=>reject(req.error);
  req.onsuccess=()=>{try{resolve(validateStore(req.result===undefined?emptyStore():req.result));}catch(e){reject(e);}};
  tx.onabort=()=>reject(tx.error||Error('Läsningen avbröts.'));
 });
}
export function mutateLocal(db,change,expectedRevision){
 return new Promise((resolve,reject)=>{
  let tx;try{tx=db.transaction(STORE,'readwrite');}catch(e){reject(e);return;}
  const store=tx.objectStore(STORE),req=store.get(KEY);let result,error;
  req.onsuccess=()=>{
    try{
      const current=validateStore(req.result===undefined?emptyStore():req.result);
      if(expectedRevision!==current.revision)throw Error('En annan flik har uppdaterat registret. Ladda om de lokala uppgifterna och försök igen.');
      result=change(structuredClone(current));result.revision=current.revision+1;validateStore(result);
      store.put(result,KEY);
    }catch(e){error=e;tx.abort();}
  };
  tx.oncomplete=()=>resolve(result);
  tx.onabort=()=>reject(error||tx.error||Error('Lagringen avbröts – ingen ändring genomförd.'));
  tx.onerror=()=>{ /* onabort is the authoritative failure, no success before oncomplete */ };
 });
}
