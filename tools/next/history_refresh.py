"""Manuell, privat variant av tidigare verifierad 48h modified-överlapp + årsavstämning.
Originalet är aldrig mål; en explicit ny kopia får endast användas efter verifierat kvitto.
"""
from __future__ import annotations
import argparse, contextlib, collections, datetime as dt, hashlib, json, pathlib, shutil, sqlite3, time, os
from history_import import BOUNDARY, HIST_END, LIMIT, Region, connect, private_path, predicate, retrieve, retrieve_filter, source_dates, status, ingest
from next_candidates import instant, iso, UTC

def private_sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def source_watermark(db):
    r=db.execute("SELECT value FROM meta WHERE key='verified_modified_through'").fetchone()
    if r:return instant(r[0])
    v=db.execute("SELECT min(queried_at) FROM batches WHERE status='complete'").fetchone()[0]
    if not v:raise ValueError('No verified initial fetch time')
    return instant(v) # not last batch: some earlier intervals may already have changed.

def modified_plan(db,region,until,fetch=retrieve_filter):
    if not status(db)['complete']:raise ValueError('Initial history not complete')
    previous=source_watermark(db)
    if until<=previous:raise ValueError('New verified watermark must advance')
    lo=previous-dt.timedelta(hours=48)
    leaf=[(r['id'],r['lo'],r['hi']) for r in db.execute('SELECT id,lo,hi FROM batches WHERE status="complete" ORDER BY lo')]
    found={}
    checks=[]
    def walk(a,b):
        cql=predicate(region,'',HIST_END)+f" AND modified >= '{iso(a)}' AND modified < '{iso(b)}'"
        j,digest=fetch(cql,1);n=j['numberMatched']
        if n==LIMIT:
            if (b-a).total_seconds()<2:raise ValueError('Capped modified interval too fine; stop')
            m=a+(b-a)/2;walk(a,m);walk(m,b);return
        if len(j['features'])!=n:
            time.sleep(.6);j,digest=fetch(cql,n)
        if len(j['features'])!=n or j['numberMatched']!=n:raise ValueError('Incomplete modified interval')
        for f in j['features']:
            p=f['properties'];m=instant(p['modified']);rid=p['occurrenceId']
            if p.get('dataProviderId')!=1 or p.get('organismGroup')!='Fåglar' or p.get('isPresentObservation') is not True or not a<=m<b or not isinstance(rid,str) or rid in found:raise ValueError('Invalid or moved modified source row')
            end,_=source_dates(p['endDate']);dest=[x[0] for x in leaf if (not x[1] or x[1]<=end) and end<x[2]]
            if len(dest)!=1:raise ValueError('Modified row outside exact historical partition')
            old=db.execute('SELECT batch_id FROM observations WHERE occurrence_id=?',(rid,)).fetchone()
            found[rid]=set(dest)|({old[0]} if old else set())
        checks.append({'from':iso(a),'before':iso(b),'count':n,'responseSHA256':digest})
    walk(lo,until)
    targets=sorted(set().union(*found.values()) if found else set())
    return {'mode':'modified','from':iso(lo),'through':iso(until),'previousWatermark':iso(previous),'sourceRows':len(found),'checks':checks,'targetBatchIds':targets}
def year_plan(db,year):
    if not status(db)['complete'] or not 1<=year<=2026:raise ValueError('Invalid/full history required')
    lo=(dt.date(year,1,1)-dt.timedelta(days=1) if year>1 else dt.date(1,1,1)).isoformat();hi=f'{year+1}-01-01'
    ids=[r[0] for r in db.execute("SELECT id FROM batches WHERE status='complete' AND hi>? AND (lo='' OR lo<?) ORDER BY lo",(lo,hi))]
    if not ids:raise ValueError('No matching full intervals')
    return {'mode':'year','year':year,'targetBatchIds':ids}
def apply_plan(db,region,plan,fetch=retrieve,max_batches=20):
    # Only a *new private copy* is passed here. Other writers cannot see any result.
    before=status(db);original_watermark=source_watermark(db)
    if not before['complete']:raise ValueError('Invalid base batch coverage')
    ids=plan['targetBatchIds']
    if len(ids)>max_batches:raise ValueError('Too many target intervals for approved private pass')
    if len(ids)!=len(set(ids)):raise ValueError('Duplicate target interval')
    old={}
    if ids:
        marks=','.join('?' for _ in ids)
        # Retain only stable IDs/day/track in memory, never coordinates.
        old={r[0]:tuple(r[1:]) for r in db.execute(f'SELECT occurrence_id,taxon_id,day,track FROM observations WHERE batch_id IN ({marks})',ids)}
        with db:
            db.execute(f'DELETE FROM observations WHERE batch_id IN ({marks})',ids)
            db.execute(f"UPDATE batches SET status='pending',reported=NULL,received=NULL,accepted=NULL,reasons=NULL,response_sha=NULL,hint=NULL WHERE id IN ({marks})",ids)
    n=0
    while True:
        b=db.execute("SELECT * FROM batches WHERE status='pending' ORDER BY lo").fetchone()
        if not b:break
        n+=1
        if n>max_batches:raise ValueError('Split target exceeded review budget; no promotion')
        ingest(db,region,b['lo'],b['hi'],b['id'],fetch)
    after=status(db)
    if not after['complete'] or db.execute('PRAGMA integrity_check').fetchone()[0]!='ok' or db.execute('PRAGMA foreign_key_check').fetchall():raise ValueError('Refreshed candidate incomplete')
    current={r[0]:tuple(r[1:]) for r in db.execute('SELECT occurrence_id,taxon_id,day,track FROM observations')}
    missing=len(set(old)-set(current));changed=sum(current[k]!=v for k,v in old.items() if k in current)
    with db:
        db.execute('INSERT OR REPLACE INTO meta VALUES(?,?)',('verified_modified_through',plan['through'] if plan['mode']=='modified' else iso(original_watermark)))
    return {'completedRecheckBatches':n,'acceptedBefore':before['data']['accepted'],'acceptedAfter':after['data']['accepted'],'oldAffectedRowsNoLongerAccepted':missing,'oldAffectedRowsChanged':changed,'integrity':'ok','coverageComplete':True}
def _remove_owned(path,identity):
    # A failing competing run must never delete another run's candidate.
    try:
        st=path.lstat()
        if (st.st_dev,st.st_ino)==identity:path.unlink()
    except FileNotFoundError:pass

def exclusive_private_copy(base,dest):
    base=private_path(base);dest=private_path(dest)
    if base==dest:raise ValueError('Separate private refresh candidate required')
    fd=os.open(dest,os.O_WRONLY|os.O_CREAT|os.O_EXCL|getattr(os,'O_NOFOLLOW',0),0o600)
    st=os.fstat(fd);identity=(st.st_dev,st.st_ino)
    try:
        with os.fdopen(fd,'wb') as target:
            with base.open('rb') as src:shutil.copyfileobj(src,target)
            target.flush();os.fsync(target.fileno())
        if private_path(dest)!=dest:raise ValueError('Candidate path changed')
        return identity
    except BaseException:
        _remove_owned(dest,identity);raise

def exclusive_private_receipt(path,doc):
    path=private_path(path)
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|getattr(os,'O_NOFOLLOW',0),0o600)
    identity=None
    try:
        try:
            st=os.fstat(fd);identity=(st.st_dev,st.st_ino)
            # Creation is already at most 0600, even with a permissive umask.
            # Set exact mode on this descriptor, never on a replaced path.
            os.fchmod(fd,0o600)
            with os.fdopen(fd,'w',encoding='utf-8',closefd=False) as target:
                json.dump(doc,target,ensure_ascii=False,indent=2)
                target.flush();os.fsync(fd)
        finally:
            os.close(fd)
        if private_path(path)!=path:raise ValueError('Receipt path changed')
        now=path.lstat()
        if (now.st_dev,now.st_ino)!=identity:raise ValueError('Receipt identity changed')
    except BaseException:
        if identity is not None:_remove_owned(path,identity)
        raise

def main():
    p=argparse.ArgumentParser();p.add_argument('--base',required=True);p.add_argument('--expected-base-sha256',required=True);p.add_argument('--candidate',required=True);p.add_argument('--receipt',required=True);p.add_argument('--year',type=int);p.add_argument('--max-batches',type=int,default=20);a=p.parse_args()
    base=private_path(a.base);dest=private_path(a.candidate);receipt=private_path(a.receipt)
    if len({base,dest,receipt})!=3 or dest.exists() or receipt.exists() or not 1<=a.max_batches<=60 or private_sha(base)!=a.expected_base_sha256 or pathlib.Path(str(base)+'-wal').exists():raise ValueError('Exact unchanged base and fresh private destination required')
    identity=exclusive_private_copy(base,dest)
    try:
        with contextlib.closing(connect(dest)) as db:
            region=Region()
            plan=year_plan(db,a.year) if a.year is not None else modified_plan(db,region,dt.datetime.now(UTC))
            result=apply_plan(db,region,plan,max_batches=a.max_batches)
        if private_sha(base)!=a.expected_base_sha256:raise ValueError('Base changed during private recheck')
        doc={'boundaryVersion':BOUNDARY,'baseSHA256':a.expected_base_sha256,'candidateSHA256':private_sha(dest),'plan':plan,'result':result,'verifiedAt':iso(dt.datetime.now(UTC)),'status':'private-review-only'}
        exclusive_private_receipt(receipt,doc)
    except BaseException:
        # A failed copy must not be mistaken for a candidate. Keep no promoted results.
        _remove_owned(dest,identity)
        raise
    print('Private recheck candidate and receipt only; no automatic promotion/publication.')
if __name__=='__main__':main()
