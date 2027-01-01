"""Private read-only bridge from explicitly reconciled System B/C records to checklist v2.
Never creates a second observation master, guesses taxonomy or location, or reads credentials.
"""
from __future__ import annotations
import argparse, hashlib, json, os, pathlib, tempfile, datetime as dt
from history_import import private_path, BOUNDARY
from next_candidates import YEAR, TZ, UTC, instant, parse_day, text_name, taxon, validate_crosses

def read_source(spec):
    if set(spec)!={'sourceKey','kind','path','sha256'} or spec['kind'] not in ('system-b','system-c','other-private') or not text_name(spec['sourceKey']) or '#' in spec['sourceKey']:
        raise ValueError('Invalid private source declaration')
    p=private_path(spec['path']);body=p.read_bytes()
    if hashlib.sha256(body).hexdigest()!=spec['sha256']:raise ValueError('Private source revision changed')
    doc=json.loads(body);out={}
    if spec['kind']=='system-b':
        if doc.get('year')!=YEAR or not isinstance(doc.get('observations'),list):raise ValueError('Wrong System B year or schema')
        if doc.get('totalObservations')!=len(doc['observations']) or any(not isinstance(r.get('id'),(str,int)) or isinstance(r.get('id'),bool) or not str(r.get('id')) for r in doc['observations']):raise ValueError('System B count mismatch')
        rows=[(str(r['id']),r['startdatum'],r['artnamn']) for r in doc['observations']]
    elif spec['kind']=='system-c':
        if not isinstance(doc.get('species'),list) or parse_day(doc.get('date')).year!=YEAR:raise ValueError('Wrong System C schema')
        rows=[(str(i),doc['date'],r['name']) for i,r in enumerate(doc['species'])]
    else:
        # Only a privately verified, evidence-bearing normalized inventory of other known sources,
        # e.g. direct daily notes and pending entries. Never fetch or infer a source.
        if set(doc)!={'year','records'} or doc['year']!=YEAR or not isinstance(doc['records'],list):raise ValueError('Wrong additional private source')
        rows=[(str(r['rowId']),r['date'],r['name']) for r in doc['records']]
    for local,d,name in rows:
        key=spec['sourceKey']+'#'+local
        if key in out or not local or not text_name(name) or parse_day(d).year!=YEAR:raise ValueError('Invalid or duplicated source row')
        out[key]=(d,name)
    return out

def prepare(inventory,now):
    required={'schemaVersion','year','boundaryVersion','completeFrom','completeThrough','authority','evidence','sources','excursionsCoverage','otherSourcesCoverage','decisions'}
    if not isinstance(inventory,dict) or set(inventory)!=required or inventory['schemaVersion']!=1 or inventory['year']!=YEAR or inventory['boundaryVersion']!=BOUNDARY or inventory['authority']!='verified-private-register':
        raise ValueError('Verified source inventory required')
    if not all(isinstance(inventory[k],str) and inventory[k].strip() for k in ['evidence','excursionsCoverage','otherSourcesCoverage']):raise ValueError('Missing evidence of complete source coverage')
    through=instant(inventory['completeThrough'])
    if through>now:raise ValueError('Future source coverage')
    if not isinstance(inventory['sources'],list) or sum(s.get('kind')=='system-b' for s in inventory['sources'])!=1:raise ValueError('Exactly one current System B register required')
    src={};source_keys=set()
    for spec in inventory['sources']:
        if spec['sourceKey'] in source_keys:raise ValueError('Duplicate source key')
        source_keys.add(spec['sourceKey']);src.update(read_source(spec))
    if any(parse_day(d)>through.astimezone(TZ).date() for d,_ in src.values()):raise ValueError('Source row beyond verified coverage')
    decisions=inventory['decisions']
    if not isinstance(decisions,list) or len(decisions)!=len(src):raise ValueError('Not all source rows reconciled')
    seen=set();canonical={}
    for d in decisions:
        if not isinstance(d,dict) or d.get('sourceRow') not in src or d['sourceRow'] in seen:raise ValueError('Unknown or repeated source row')
        seen.add(d['sourceRow']);rawdate,rawname=src[d['sourceRow']]
        if d.get('decision')=='excluded':
            if set(d)!={'sourceRow','decision','reason','evidence'} or d['reason'] not in ('outside-project','not-a-verified-species','not-observer','not-natural','not-an-observation','duplicate-of-excluded') or not d['evidence']:raise ValueError('Unresolved exclusion; stop')
            continue
        keys={'sourceRow','decision','canonicalId','taxonId','name','date','occurredAt','verifiedAt','ownerObserved','observerInside','birdInside','first','publicCrossApproved','publicHitApproved','evidence'}
        if set(d)!=keys or d['decision']!='included' or not isinstance(d['canonicalId'],str) or not d['canonicalId'] or not d['evidence'] or not taxon(d['taxonId']) or not text_name(d['name']) or any(type(d[k]) is not bool for k in ['ownerObserved','observerInside','birdInside','first','publicCrossApproved','publicHitApproved']):
            raise ValueError('Unresolved observation or missing decision')
        if d['ownerObserved'] is not True or not (d['observerInside'] or d['birdInside']) or d['date']!=rawdate:raise ValueError('Field rule or source date not met')
        # A name can be corrected only in the explicit verified decision, never fuzzy-matched.
        if instant(d['verifiedAt'])>through or instant(d['verifiedAt']).astimezone(TZ).date()<parse_day(d['date']) or (d['occurredAt'] is not None and (instant(d['occurredAt'])>instant(d['verifiedAt']) or instant(d['occurredAt']).astimezone(TZ).date()!=parse_day(d['date']))) or (d['publicHitApproved'] and not d['publicCrossApproved']):raise ValueError('Incorrect private observation timing or publication consent')
        row={k:d[k] for k in ['taxonId','name','date','occurredAt','verifiedAt','publicCrossApproved','publicHitApproved','first']}
        old=canonical.get(d['canonicalId'])
        if old is not None and old!=row:raise ValueError('Conflicting duplicate decision')
        canonical[d['canonicalId']]=row
    grouped={}
    for r in canonical.values():grouped.setdefault(r['taxonId'],[]).append(r)
    crosses=[]
    for tid,rows in grouped.items():
        firsts=[r for r in rows if r['first']]
        if len(firsts)!=1:raise ValueError('Actual first observation must be explicitly verified')
        f=firsts[0]
        if f['date']!=min(r['date'] for r in rows):raise ValueError('Later observation marked first')
        same=[r for r in rows if r['date']==f['date']]
        # Time in System B is rounded, not proved exact. If same-day order is ambiguous,
        # the first day can still be known; no exact timestamp and no same-day hit proof.
        if len(same)>1:
            if f['occurredAt'] is not None:
                if any(r['occurredAt'] is None for r in same) or any(instant(r['occurredAt'])<instant(f['occurredAt']) for r in same):raise ValueError('First chronology unproved')
        crosses.append({k:v for k,v in f.items() if k!='first'})
    # Revision incorporates exact inventory and all source hashes and decisions; no source identifiers leave private output.
    revision=hashlib.sha256(json.dumps(inventory,sort_keys=True,ensure_ascii=False).encode()).hexdigest()
    result={'schemaVersion':2,'year':YEAR,'boundaryVersion':BOUNDARY,'verified':True,'completeFrom':inventory['completeFrom'],'completeThrough':inventory['completeThrough'],'authority':inventory['authority'],'sourceRevision':revision,'evidence':inventory['evidence'],'crosses':sorted(crosses,key=lambda r:r['taxonId'])}
    validate_crosses(result,now)
    return result

def main():
    p=argparse.ArgumentParser();p.add_argument('--inventory',required=True);p.add_argument('--output',required=True);a=p.parse_args()
    src=private_path(a.inventory);out=private_path(a.output)
    if src==out:raise ValueError('Never overwrite source inventory')
    result=prepare(json.loads(src.read_bytes()),dt.datetime.now(UTC))
    fd,name=tempfile.mkstemp(prefix='.checklist-',dir=out.parent);os.close(fd);tmp=pathlib.Path(name)
    try:tmp.write_text(json.dumps(result,ensure_ascii=False)+'\n');os.chmod(tmp,0o600);tmp.replace(out)
    finally:
        if tmp.exists():tmp.unlink()
    print('Verified private checklist generated; output never belongs in repo or docs.')
if __name__=='__main__':main()
