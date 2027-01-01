#!/usr/bin/env python3
"""Build reviewed, coordinate-free candidate snapshots from the private history DB."""
from __future__ import annotations
import argparse, collections, datetime as dt, hashlib, json, pathlib, re, unicodedata, urllib.parse, urllib.request
from zoneinfo import ZoneInfo
from history_import import BOUNDARY, HIST_END, ROOT, SOURCE, connect, private_path, status

YEAR=2027
TZ=ZoneInfo('Europe/Stockholm')
UTC=dt.timezone.utc
HORIZON=30
MIN_YEARS=3
MIN_DAYS=3
MIN_COVERAGE_YEARS=5
DEFAULT_HIT_HOURS=72
MAX_CHECKLIST_AGE=dt.timedelta(hours=6)
TERMS='https://www.slu.se/artdatabanken/rapportering-och-fynd/oppna-data-och-apier/api-villkor/'
CAPABILITIES=SOURCE+'?service=WFS&version=2.0.0&request=GetCapabilities'
DATASET='urn:lsid:artdata.slu.se:SOS:Artportalen'
DATASET_LICENSE='https://creativecommons.org/publicdomain/zero/1.0/legalcode'
SOS_METADATA='https://github.com/biodiversitydata-se/SOS/blob/78f29a61ae458809afa36a996730cd882587105b/Src/SOS.Lib/Resources/DataProvider/Eml/Artportalen.eml.xml'
TERMS_NOTICE_SHA='bd9095ed9740d9d2ce31129b441bc26c14c247c171f5f7a1a4ed396990f9ba8b'
RAW='https://raw.githubusercontent.com/hktcr/mellan-as-och-a/'
RUNS='https://api.github.com/repos/hktcr/mellan-as-och-a/actions/runs'
SITE='https://hakankarlsson.se/'
LIVE='https://hakankarlsson.se/data/next.json'
REPO='https://api.github.com/repos/hktcr/mellan-as-och-a/commits/main'
def instant(v):
    if not isinstance(v,str):raise ValueError('Invalid timestamp')
    x=dt.datetime.fromisoformat(v.replace('Z','+00:00'))
    if x.tzinfo is None:raise ValueError('Timezone required')
    return x.astimezone(UTC)
def iso(x):return x.astimezone(UTC).isoformat().replace('+00:00','Z')
def parse_day(s):
    if not isinstance(s,str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}',s):raise ValueError('Invalid date')
    return dt.date.fromisoformat(s)
def text_name(value):
    return isinstance(value,str) and value.strip()==value and 0<len(value)<=100 and not any(ord(c)<32 or ord(c)==127 for c in value)
def taxon(x):return isinstance(x,str) and bool(re.fullmatch(r'[1-9]\d{0,19}',x))
def namekey(x):return unicodedata.normalize('NFC',x).casefold().translate(str.maketrans({'å':'{a','ä':'{b','ö':'{c'}))
def window(today):
    if today.year!=YEAR:return []
    return [(today+dt.timedelta(days=i),HORIZON-i) for i in range(HORIZON) if (today+dt.timedelta(days=i)).year==YEAR]
def full_years(db):
    intervals=[(dt.date.fromisoformat(r[0]) if r[0] else dt.date(1,1,1),dt.date.fromisoformat(r[1])) for r in db.execute('SELECT lo,hi FROM batches WHERE status="complete" ORDER BY lo')]
    merged=[]
    for a,b in intervals:
        if merged and a<=merged[-1][1]:merged[-1]=(merged[-1][0],max(b,merged[-1][1]))
        else:merged.append((a,b))
    earliest=db.execute('SELECT min(day) FROM observations').fetchone()[0]
    if not earliest:return []
    start=parse_day(earliest).year
    return [y for y in range(start,YEAR) if any(a<=(dt.date(y,1,1)-dt.timedelta(days=1) if y>1 else dt.date(1,1,1)) and b>=dt.date(y+1,1,1) for a,b in merged)]
def cutoff(now,through):
    midnight=dt.datetime.combine(now.astimezone(TZ).date()+dt.timedelta(days=1),dt.time.min,TZ).astimezone(UTC)
    return min(through+MAX_CHECKLIST_AGE,midnight)
def source_notice_present(body):
    try:
        html=body.decode('utf-8')
        match=re.search(r'<p[^>]*id="next-terms"[^>]*>([^<]*)</p>',html)
        return bool(match and hashlib.sha256(match[1].encode()).hexdigest()==TERMS_NOTICE_SHA
                    and 'href="'+TERMS+'"' in html and 'href="'+SOS_METADATA+'"' in html
                    and 'SLU Artdatabanken (2027)' in html and 'href="https://www.artportalen.se/"' in html)
    except (UnicodeError,TypeError):return False
def validate_source_review(doc,now):
    # Published normal-use route is sufficient when the source, service,
    # catalogue and notices support it. No invented licensor approval.
    keys={'schemaVersion','termsUrl','termsLastChanged','scope','providerId','layer','datasetId','datasetLicense','datasetMetadata','serviceDecision','capabilitiesUrl','capabilitiesSHA256','fees','accessConstraints','termsNotice','reviewedAt','evidence'}
    if (not isinstance(doc,dict) or set(doc)!=keys or doc['schemaVersion']!=3 or doc['termsUrl']!=TERMS
        or doc['termsLastChanged']!='2022-10-11' or doc['scope']!='public-wfs-derived-candidate-scores'
        or type(doc['providerId']) is not int or doc['providerId']!=1 or doc['layer']!='SOS:SpeciesObservations'
        or doc['datasetId']!=DATASET or doc['datasetLicense']!=DATASET_LICENSE or doc['datasetMetadata']!=SOS_METADATA
        or doc['serviceDecision'] not in ('published-normal-use','applicable-approval-documented')
        or doc['capabilitiesUrl']!=CAPABILITIES or not isinstance(doc['capabilitiesSHA256'],str) or not re.fullmatch(r'[a-f0-9]{64}',doc['capabilitiesSHA256'])
        or doc['fees']!='NONE' or doc['accessConstraints']!='NONE' or doc['termsNotice']!='2022-10-11'
        or not isinstance(doc['evidence'],str) or not doc['evidence'].strip()
        or not now-dt.timedelta(days=30)<=instant(doc['reviewedAt'])<=now):
        raise ValueError('Documented dataset rights and applicable published normal-use conditions or specific approval required')
    return doc
def validate_crosses(doc,now):
    if not isinstance(doc,dict) or set(doc)!= {'schemaVersion','year','boundaryVersion','verified','completeFrom','completeThrough','authority','sourceRevision','evidence','crosses'} or doc['schemaVersion']!=2 or doc['year']!=YEAR or doc['boundaryVersion']!=BOUNDARY or doc['verified'] is not True or not isinstance(doc['crosses'],list):raise ValueError('Current verified authoritative checklist required')
    through=instant(doc['completeThrough'])
    if doc['completeFrom']!='2027-01-01' or doc['authority'] not in ['owner-confirmed','verified-private-register'] or not all(isinstance(doc[k],str) and doc[k].strip() for k in ['sourceRevision','evidence']):
        raise ValueError('Checklist requires explicit source revision, coverage and authority evidence')
    if through>now or through.astimezone(TZ).date()!=now.astimezone(TZ).date() or now>=cutoff(now,through):raise ValueError('Checklist not current; verify all first crosses again')
    output={}
    for r in doc['crosses']:
        if not isinstance(r,dict) or set(r)!= {'taxonId','name','date','occurredAt','verifiedAt','publicCrossApproved','publicHitApproved'} or not taxon(r['taxonId']) or not text_name(r['name']) or type(r['publicHitApproved']) is not bool or type(r['publicCrossApproved']) is not bool or (r['publicHitApproved'] and not r['publicCrossApproved']):raise ValueError('Invalid cross row')
        d=parse_day(r['date']);v=instant(r['verifiedAt']);observed=instant(r['occurredAt']) if r['occurredAt'] is not None else None
        if d.year!=YEAR or d>now.astimezone(TZ).date() or v>through or v.astimezone(TZ).date()<d or (observed and (observed>v or observed.astimezone(TZ).date()!=d)) or r['taxonId'] in output:raise ValueError('Invalid first-cross chronology')
        output[r['taxonId']]={**r,'day':d,'verified':v,'occurred':observed}
    return output
def reconcile_public(crosses,doc):
    # Public rows can establish an inconsistency, never completeness.
    if not isinstance(doc,dict) or doc.get('schemaVersion')!=1 or doc.get('year')!=YEAR or doc.get('boundaryVersion')!=BOUNDARY or doc.get('status') not in ('ready','not-imported') or not isinstance(doc.get('finds'),list) or (doc['status']=='not-imported' and doc['finds']):
        raise ValueError('Public find register invalid')
    for r in doc['finds']:
        if r.get('verified') is not True or r.get('visibility')!='public' or not taxon(r.get('taxonId')) or not text_name(r.get('name')) or type(r.get('yearFirst')) is not bool:raise ValueError('Invalid public find')
        x=crosses.get(r['taxonId'])
        if not x or parse_day(r['date'])<x['day'] or (r['yearFirst'] and r['date']!=x['date']) or not x['publicCrossApproved']:
            raise ValueError('Public finds contradict authoritative current checklist')
def rank(db,today,crosses,years,complete):
    weights={f'{d.month:02d}-{d.day:02d}':w for d,w in window(today)}
    if not weights or len(years)<MIN_COVERAGE_YEARS:return []
    yset=set(years);groups=collections.defaultdict(lambda:collections.defaultdict(set));names=collections.defaultdict(set)
    # Per taxon and full observation date, every record and overlapping track counts once globally.
    for r in db.execute('SELECT DISTINCT taxon_id,name,day,track FROM observations'):
        tid,name,date,track=r
        if tid in crosses or int(date[:4]) not in yset or date[5:] not in weights:continue
        groups[tid][date].add(track);names[tid].add(name)
    candidates=[]
    for tid,dates in groups.items():
        if len(dates)<MIN_DAYS or len({d[:4] for d in dates})<MIN_YEARS or len(names[tid])!=1:continue
        score=sum(weights[d[5:]] for d in dates)
        # For hints, date-level exclusive support only; a date in both tracks is shared, not two votes.
        exclusive={'as':[],'a':[]};mixed=[]
        for date,tracks in dates.items():
            if tracks=={'as'}:exclusive['as'].append(date)
            elif tracks=={'a'}:exclusive['a'].append(date)
            else:mixed.append(date)
        hint=None
        if complete and len(dates)>=8 and len(mixed)*2<len(dates):
            valid={k:len(v)>=5 and len({d[:4] for d in v})>=3 for k,v in exclusive.items()}
            scores={k:sum(weights[d[5:]] for d in v) for k,v in exclusive.items()}
            total=sum(scores.values())
            if total:
                for k in ('as','a'):
                    if valid[k] and scores[k]/total>=.70:hint=k
                if hint is None and all(valid.values()):hint='both'
        candidates.append({'taxonId':tid,'name':next(iter(names[tid])),'score':score,'areaHint':hint})
    return sorted(candidates,key=lambda r:(-r['score'],namekey(r['name']),r['taxonId']))[:3]
def public_snapshot_checks(s):
    if not isinstance(s,dict) or set(s)!={'schemaVersion','year','boundaryVersion','status','reason','generatedAt','day','endDay','validUntil','coverage','candidates','hits','hitHours'} or s['schemaVersion']!=3 or s['year']!=YEAR or s['boundaryVersion']!=BOUNDARY or s['status'] not in ['not-imported','limited','ready','wrong-year']:raise ValueError('Invalid public candidate schema')
    if s['reason'] not in ['history-incomplete','crosses-not-verified','history-not-imported','history-insufficient','wrong-year','ok','history-partial','source-use-unverified']:raise ValueError('Bad state reason')
    cv=s['coverage']
    if cv is not None and (not isinstance(cv,dict) or set(cv)!={'complete','completeYears','completedBatches','pendingBatches','acceptedRecords'} or type(cv['complete']) is not bool or not isinstance(cv['completeYears'],list) or any(type(y) is not int or y<1 or y>=YEAR for y in cv['completeYears']) or sorted(set(cv['completeYears']))!=cv['completeYears'] or any(type(cv[x]) is not int or cv[x]<0 for x in ['completedBatches','pendingBatches','acceptedRecords'])):raise ValueError('Invalid coverage')
    if type(s['hitHours']) is not int or not 1<=s['hitHours']<=336:raise ValueError('Bad hit window')
    if s['generatedAt'] is not None:instant(s['generatedAt'])
    if s['day'] is not None:parse_day(s['day'])
    if s['endDay'] is not None:parse_day(s['endDay'])
    if s['status']=='ready' and (cv is None or not cv['complete'] or s['reason']!='ok' or cv['pendingBatches'] or len(cv['completeYears'])<MIN_COVERAGE_YEARS):raise ValueError('Incomplete source labeled ready')
    if cv is not None and cv['complete'] and cv['pendingBatches']:raise ValueError('Contradictory coverage')
    generated=instant(s['generatedAt']) if s['generatedAt'] else None
    until=instant(s['validUntil']) if s['validUntil'] else None
    if generated and s['day']!=generated.astimezone(TZ).date().isoformat():raise ValueError('Snapshot day/time mismatch')
    if s['day'] and parse_day(s['day']).year==YEAR and s['endDay']!=window(parse_day(s['day']))[-1][0].isoformat():raise ValueError('Invalid forecast window')
    if until and (not generated or until<=generated or until-generated>MAX_CHECKLIST_AGE or until>cutoff(generated,generated)):raise ValueError('Invalid snapshot expiry')
    if not isinstance(s['candidates'],list) or len(s['candidates'])>3 or not isinstance(s['hits'],list):raise ValueError('Bad candidates')
    seen=set()
    for c in s['candidates']:
        if not isinstance(c,dict) or set(c)!={'taxonId','name','score','areaHint'} or not taxon(c['taxonId']) or not text_name(c['name']) or type(c['score']) is not int or c['score']<=0 or c['areaHint'] not in [None,'as','a','both'] or c['taxonId'] in seen:raise ValueError('Invalid candidate record')
        seen.add(c['taxonId'])
    for h in s['hits']:
        if not isinstance(h,dict) or set(h)!={'taxonId','name','recognizedAt','expiresAt'} or not taxon(h['taxonId']) or not text_name(h['name']) or h['taxonId'] in seen or (h['recognizedAt'] is None)!=(h['expiresAt'] is None):raise ValueError('Invalid public hit')
        seen.add(h['taxonId'])
    if s['status'] in ['not-imported','wrong-year'] and (s['candidates'] or s['hits']):raise ValueError('Data in empty state')
    if (s['candidates'] or s['hits']) and (cv is None or not generated or not until or not s['day'] or s['reason'] not in ['ok','history-partial']):raise ValueError('Data without eligible, current verified checklist')
    if s['reason']=='source-use-unverified' and cv is not None:raise ValueError('Derived coverage without source clearance')
    if s['reason'] in ['ok','history-partial'] and (cv is None or not until):raise ValueError('Missing verified checklist expiry')
    if s['reason']=='history-partial' and (cv is None or cv['complete'] or s['status']!='limited'):raise ValueError('Wrong partial state')
    if any(c['areaHint'] is not None for c in s['candidates']) and (cv is None or not cv['complete']):raise ValueError('Area hint without full coverage')
    if any(h['recognizedAt'] is not None and (instant(h['recognizedAt'])>generated or instant(h['expiresAt'])<=generated or not dt.timedelta(hours=1)<=instant(h['expiresAt'])-instant(h['recognizedAt'])<=dt.timedelta(hours=336)) for h in s['hits']):raise ValueError('Invalid hit timing')
    return s
def validate_live(body,expected_sha,commit,seen_at,proof):
    if hashlib.sha256(body).hexdigest()!=expected_sha or not re.fullmatch(r'[a-f0-9]{40}',commit) or not isinstance(proof,dict) or set(proof)!={'runId','frontendSHA','indexSHA','findsSHA'} or not re.fullmatch(r'[1-9][0-9]*',proof['runId']) or not all(re.fullmatch(r'[a-f0-9]{64}',proof[k]) for k in ['frontendSHA','indexSHA','findsSHA']):raise ValueError('No exact publication evidence')
    snap=public_snapshot_checks(json.loads(body))
    generated=instant(snap['generatedAt']) if snap['generatedAt'] else None
    if not (snap['candidates'] or snap['hits']) or not generated or generated>seen_at or not snap['validUntil'] or seen_at>=instant(snap['validUntil']) or parse_day(snap['day'])!=seen_at.astimezone(TZ).date() or seen_at.astimezone(TZ).year!=YEAR:raise ValueError('Not a current actually observed candidate snapshot')
    return snap
def eligible_first(db,tid,x):
    # Need a real observed earlier candidate, not a build or a legacy row.
    first=db.execute('SELECT min(p.observed_at) FROM publications p JOIN publication_proofs q ON q.snapshot_hash=p.snapshot_hash AND q.commit_id=p.commit_id AND q.observed_at=p.observed_at AND q.finds_sha IS NOT NULL WHERE p.year=? AND p.taxon_id=?',(YEAR,tid)).fetchone()[0]
    if first is None or not x['publicHitApproved']:return None
    t=instant(first)
    if x['verified']<=t or (x['occurred'] is not None and x['occurred']<=t) or (x['occurred'] is None and x['day']<=t.astimezone(TZ).date()):return None
    return first
def active_hits(db,crosses,now,hours):
    # Pending means eligible for a first live display, never an invented timestamp.
    # Local builds do not start or extend the clock.
    output=[]
    for tid,x in crosses.items():
        first=eligible_first(db,tid,x)
        if first is None:continue
        stored=db.execute('SELECT h.*,q.observed_at AS proven_at FROM hits h LEFT JOIN hit_publication_proofs hp ON hp.year=h.year AND hp.taxon_id=h.taxon_id LEFT JOIN publication_proofs q ON q.snapshot_hash=hp.snapshot_hash WHERE h.year=? AND h.taxon_id=?',(YEAR,tid)).fetchone()
        if stored:
            if stored['first_day']!=x['date'] or stored['published_at']!=first or not stored['proven_at'] or stored['proven_at']!=stored['recognized_at'] or not stored['expires_at']:continue
            recognized=instant(stored['recognized_at']);expires=instant(stored['expires_at'])
            if recognized<=now<expires:output.append({'taxonId':tid,'name':x['name'],'recognizedAt':iso(recognized),'expiresAt':iso(expires)})
        else:
            output.append({'taxonId':tid,'name':x['name'],'recognizedAt':None,'expiresAt':None})
    return sorted(output,key=lambda h:(h['recognizedAt'] or '9999',h['taxonId']),reverse=True)
def register_live_snapshot(db,body,expected_sha,commit,seen_at,proof,cross_doc,source_review,public_finds):
    """Validate the exact live bytes and atomically register BOTH hits and candidates.
    A failed reconstruction or write cannot leave a partial publication proof.
    The first observed live timestamp, not build or verification time, anchors hits.
    """
    snap=validate_live(body,expected_sha,commit,seen_at,proof)
    crosses=validate_crosses(cross_doc,seen_at);validate_source_review(source_review,seen_at)
    if hashlib.sha256(public_finds).hexdigest()!=proof['findsSHA']:raise ValueError('Finds bytes do not match live proof')
    reconcile_public(crosses,json.loads(public_finds))
    db.execute('BEGIN IMMEDIATE')
    try:
        prior=db.execute('SELECT * FROM publication_proofs WHERE snapshot_hash=?',(expected_sha,)).fetchone()
        if prior:
            if (prior['commit_id'],prior['run_id'],prior['frontend_sha'],prior['index_sha'],prior['finds_sha'])!=(commit,proof['runId'],proof['frontendSHA'],proof['indexSHA'],proof['findsSHA']):raise ValueError('Conflicting proof for previously registered snapshot')
            db.commit();return False
        generated=instant(snap['generatedAt'])
        if build(db,generated,cross_doc,snap['hitHours'],source_review)!=snap:raise ValueError('Live snapshot does not match exact reviewed private inputs and ledger')
        # Validate each hit against BEFORE-current-snapshot evidence. No new
        # candidate in this snapshot can ever justify a simultaneous hit.
        for h in snap['hits']:
            x=crosses[h['taxonId']];first=eligible_first(db,h['taxonId'],x)
            if first is None:raise ValueError('Hit lacks historically earlier actual live candidate')
            if h['recognizedAt'] is not None:
                if instant(h['expiresAt'])<=seen_at:continue # not visible at observed live time
                continue # existing anchored hit, not a new interval
            if db.execute('SELECT 1 FROM hits WHERE year=? AND taxon_id=?',(YEAR,h['taxonId'])).fetchone():raise ValueError('Pending hit already registered; rebuild')
        # No nested transaction/commit: either all proof, candidates and new
        # hits survive, or none do. The stored time is the actual live check.
        db.execute('INSERT INTO publication_proofs VALUES(?,?,?,?,?,?,?)',(expected_sha,commit,iso(seen_at),proof['runId'],proof['frontendSHA'],proof['indexSHA'],proof['findsSHA']))
        for c in snap['candidates']:
            db.execute('INSERT INTO publications VALUES(?,?,?,?,?,?)',(expected_sha,c['taxonId'],c['name'],YEAR,iso(seen_at),commit))
        for h in snap['hits']:
            if h['recognizedAt'] is not None:continue
            x=crosses[h['taxonId']];first=eligible_first(db,h['taxonId'],x)
            db.execute('INSERT INTO hits(year,taxon_id,name,first_day,published_at,recognized_at,expires_at) VALUES(?,?,?,?,?,?,?)',(YEAR,h['taxonId'],x['name'],x['date'],first,iso(seen_at),iso(seen_at+dt.timedelta(hours=snap['hitHours']))))
            db.execute('INSERT INTO hit_publication_proofs VALUES(?,?,?)',(YEAR,h['taxonId'],expected_sha))
        db.commit();return True
    except BaseException:
        db.rollback();raise
def build(db,now,cross_doc=None,hours=DEFAULT_HIT_HOURS,source_review=None):
    if not 1<=hours<=336:raise ValueError('hit duration must be 1–336 hours')
    today=now.astimezone(TZ).date();hist=status(db);years=full_years(db)
    cv={'complete':hist['complete'],'completeYears':years,'completedBatches':hist['partitionCounts'].get('complete',0),'pendingBatches':sum(v for k,v in hist['partitionCounts'].items() if k!='complete'),'acceptedRecords':hist['data']['accepted']}
    snap={'schemaVersion':3,'year':YEAR,'boundaryVersion':BOUNDARY,'status':'limited','reason':'history-incomplete','generatedAt':iso(now),'day':today.isoformat(),'endDay':window(today)[-1][0].isoformat() if window(today) else None,'validUntil':None,'coverage':cv,'candidates':[],'hits':[],'hitHours':hours}
    if source_review is None or cross_doc is None:snap['coverage']=None
    if source_review is not None:
        validate_source_review(source_review,now)
        if not source_notice_present((ROOT/'docs/index.html').read_bytes()):raise ValueError('Required source notice/attribution not present in local site')
    if today.year!=YEAR:snap.update(status='wrong-year',reason='wrong-year');return public_snapshot_checks(snap)
    if cross_doc is None:snap['reason']='crosses-not-verified';snap['status']='limited' if cv['acceptedRecords'] else 'not-imported';return public_snapshot_checks(snap)
    crosses=validate_crosses(cross_doc,now)
    if source_review is None:
        snap['reason']='source-use-unverified';return public_snapshot_checks(snap)
    snap['validUntil']=iso(cutoff(now,instant(cross_doc['completeThrough'])))
    if not cv['acceptedRecords']:snap['reason']='history-not-imported';return public_snapshot_checks(snap)
    if len(years)<MIN_COVERAGE_YEARS:snap['reason']='history-insufficient';return public_snapshot_checks(snap)
    snap['candidates']=rank(db,today,crosses,years,cv['complete'])
    # Do not let a hidden first cross selectively reveal itself through disappearance.
    # If it would affect the visible top three, withhold the complete snapshot.
    public_crosses={k:v for k,v in crosses.items() if v['publicCrossApproved']}
    if [c['taxonId'] for c in rank(db,today,public_crosses,years,cv['complete'])]!=[c['taxonId'] for c in snap['candidates']]:
        snap.update(candidates=[],hits=[],validUntil=None,reason='crosses-not-verified');return public_snapshot_checks(snap)
    snap['hits']=active_hits(db,crosses,now,hours)
    snap['status']='ready' if cv['complete'] else 'limited'
    snap['reason']='ok' if cv['complete'] else 'history-partial'
    return public_snapshot_checks(snap)
def fetch_bytes(url):
    req=urllib.request.Request(url,headers={'Cache-Control':'no-cache','User-Agent':'Mellan-as-och-a-publication-verifier/1.0'})
    with urllib.request.urlopen(req,timeout=30) as r:
        if r.status!=200 or urllib.parse.urlparse(r.url).hostname!=urllib.parse.urlparse(url).hostname:raise ValueError('Not live at expected host')
        return r.read(1_000_001)
def verify_live(commit,expected_sha,fetch=fetch_bytes):
    if not re.fullmatch(r'[a-f0-9]{40}',commit) or not re.fullmatch(r'[a-f0-9]{64}',expected_sha):raise ValueError('Invalid exact approval hashes')
    if json.loads(fetch(REPO)).get('sha')!=commit:raise ValueError('Main commit no longer matches')
    runs=json.loads(fetch(RUNS+'?head_sha='+commit+'&per_page=20')).get('workflow_runs',[])
    successful=[r for r in runs if r.get('head_sha')==commit and r.get('path')=='dynamic/pages/pages-build-deployment' and r.get('status')=='completed' and r.get('conclusion')=='success']
    if not successful:raise ValueError('No successful Pages deployment for exact commit')
    verified={}
    for path in ['data/next.json','index.html','next-on-turn.mjs','data/finds.json']:
        raw=fetch(RAW+commit+'/docs/'+path)
        url=SITE+('' if path=='index.html' else path)
        live=fetch(url+'?revision='+commit)
        if len(raw)>1_000_000 or raw!=live or raw!=fetch(url):raise ValueError('Live file differs from immutable commit: '+path)
        verified[path]=live
    if hashlib.sha256(verified['data/next.json']).hexdigest()!=expected_sha or b'next-on-turn.mjs' not in verified['index.html'] or b'id="next-candidates"' not in verified['index.html'] or b'./data/next.json' not in verified['next-on-turn.mjs'] or not source_notice_present(verified['index.html']):
        raise ValueError('Approved candidate not bound to live UI')
    if json.loads(fetch(REPO)).get('sha')!=commit:raise ValueError('Main changed during verification')
    return verified['data/next.json'],{'runId':str(successful[0]['id']),'indexSHA':hashlib.sha256(verified['index.html']).hexdigest(),'frontendSHA':hashlib.sha256(verified['next-on-turn.mjs']).hexdigest(),'findsSHA':hashlib.sha256(verified['data/finds.json']).hexdigest()},verified['data/finds.json']
def register_verified_live(db,commit,expected_sha,doc,review,fetch=fetch_bytes,clock=lambda:dt.datetime.now(UTC)):
    body,proof,finds=verify_live(commit,expected_sha,fetch)
    if json.loads(fetch(REPO)).get('sha')!=commit:raise ValueError('Main changed before recording proof')
    return register_live_snapshot(db,body,expected_sha,commit,clock(),proof,doc,review,finds)
def main():
    ap=argparse.ArgumentParser();ap.add_argument('--db',required=True)
    sub=ap.add_subparsers(dest='cmd',required=True)
    b=sub.add_parser('build');b.add_argument('--crosses');b.add_argument('--source-review');b.add_argument('--output',required=True);b.add_argument('--hit-hours',type=int,default=DEFAULT_HIT_HOURS)
    p=sub.add_parser('register-live');p.add_argument('--expected-sha256',required=True);p.add_argument('--commit',required=True);p.add_argument('--crosses',required=True);p.add_argument('--source-review',required=True)
    a=ap.parse_args();db=connect(a.db);now=dt.datetime.now(UTC)
    if a.cmd=='build':
        doc=json.loads(private_path(a.crosses).read_text()) if a.crosses else None
        review=json.loads(private_path(a.source_review).read_text()) if a.source_review else None
        if doc:reconcile_public(validate_crosses(doc,now),json.loads((ROOT/'docs/data/finds.json').read_text()))
        snap=build(db,now,doc,a.hit_hours,review)
        out=pathlib.Path(a.output).resolve()
        if out.is_relative_to(ROOT) and out!=ROOT/'docs/data/next.json':raise ValueError('Refusing other repository output')
        out.parent.mkdir(parents=True,exist_ok=True);import tempfile,os
        fd,tmp=tempfile.mkstemp(prefix='.next-',dir=out.parent);os.close(fd);temp=pathlib.Path(tmp);temp.write_text(json.dumps(snap,ensure_ascii=False,separators=(',',':'))+'\n');temp.replace(out)
        print(json.dumps({'status':snap['status'],'reason':snap['reason'],'coverage':snap['coverage'],'candidateCount':len(snap['candidates']),'hitCount':len(snap['hits'])},ensure_ascii=False))
    else:
        doc=json.loads(private_path(a.crosses).read_text());review=json.loads(private_path(a.source_review).read_text())
        written=register_verified_live(db,a.commit,a.expected_sha256,doc,review)
        print('Recorded exact live snapshot atomically.' if written else 'Exact live proof already registered; no timestamps changed.')
if __name__=='__main__':main()
