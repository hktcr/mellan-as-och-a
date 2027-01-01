"""Manual, local-only public-safe historical aggregate candidate; never publishes or reports.
Reads only a verified immutable database in an approved private path; emits coarse bands.
"""
import argparse, datetime as dt, hashlib, json, pathlib, re, sqlite3, sys
from contextlib import closing
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]/'next'))
from history_import import BOUNDARY,GEOMETRY_SHA,SOURCE,HIST_END,private_path,status
from next_candidates import full_years,validate_source_review,instant,taxon,text_name,UTC,TERMS,DATASET_LICENSE,TERMS_NOTICE_SHA,SOS_METADATA
from history_refresh import exclusive_private_receipt
ROOT=pathlib.Path(__file__).resolve().parents[2]
SCOPE='public-wfs-derived-historical-aggregates'
FILTER='Artportalen public positive birds bounding box; same Stockholm calendar day natural certain species; exact geometry + coordinate uncertainty'
MIN_DAYS=10
MIN_YEARS=5
def digest(p):
    h=hashlib.sha256()
    with p.open('rb') as f:
        for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
    return h.hexdigest()
def validate_rights(doc,now):
    # Same published normal-use evidence, explicitly scoped to historical aggregates.
    # Nothing is accepted or sent to SLU; an existing candidate-score review alone is insufficient.
    if not isinstance(doc,dict) or doc.get('scope')!=SCOPE:raise ValueError('Historical aggregate source review required')
    validate_source_review({**doc,'scope':'public-wfs-derived-candidate-scores'},now)
    return doc
def validate_taxa_review(doc,db_sha,now):
    fields={'schemaVersion','boundaryVersion','databaseSHA256','reviewedAt','eligible'}
    if not isinstance(doc,dict) or set(doc)!=fields or doc['schemaVersion']!=1 or doc['boundaryVersion']!=BOUNDARY or doc['databaseSHA256']!=db_sha or not isinstance(doc['eligible'],list) or not now-dt.timedelta(days=30)<=instant(doc['reviewedAt'])<=now:raise ValueError('Exact reviewed-snapshot taxon eligibility required')
    names={}
    for x in doc['eligible']:
        if not isinstance(x,dict) or set(x)!= {'taxonId','name','evidence'} or not taxon(x['taxonId']) or not text_name(x['name']) or x['taxonId'] in names or not isinstance(x['evidence'],str) or not x['evidence'].strip():raise ValueError('Invalid reviewed taxon')
        names[x['taxonId']]=x['name']
    if not names:raise ValueError('No species explicitly reviewed for coarse public display')
    return names
def band(n):
    return '10-24' if n<25 else '25-49' if n<50 else '50-99' if n<100 else '100+'
def area_hint(n,amb,ar,ay,vr,vy):
    # Exclusive, separate art-days support both areas; overlap/uncertain never supplies a hint.
    if amb*2>=n:return None
    ridge=ar>=MIN_DAYS and ay>=MIN_YEARS;valley=vr>=MIN_DAYS and vy>=MIN_YEARS
    if ridge and valley:return 'both'
    total=ar+vr
    if ridge and total and ar*10>=total*7:return 'as'
    if valley and total and vr*10>=total*7:return 'a'
    return None
def aggregate(db,eligible,years):
    if len(years)<MIN_YEARS:raise ValueError('Insufficient complete historical calendar years')
    result=[]
    placeholders=','.join('?' for _ in years)
    # SQL groups taxon + full day first; no individual observation IDs or raw positions returned.
    # Per month across all verified complete years, each art-day counts once.
    q=f"""WITH days AS (
      SELECT day, max(track='as') a, max(track='a') v,
       max(track IN ('both','uncertain')) u
      FROM observations WHERE taxon_id=? AND CAST(substr(day,1,4) AS INTEGER) IN ({placeholders}) GROUP BY day
    ), exclusive AS (
      SELECT day,(a=1 AND v=0 AND u=0) ridge,(v=1 AND a=0 AND u=0) valley FROM days
    )
    SELECT CAST(substr(day,6,2) AS INTEGER) mon,count(*) n,count(DISTINCT substr(day,1,4)) yrs,
      sum(NOT(ridge OR valley)) ambiguous,sum(ridge) ridgedays,
      count(DISTINCT CASE WHEN ridge THEN substr(day,1,4) END) ridgeyears,
      sum(valley) valleydays,count(DISTINCT CASE WHEN valley THEN substr(day,1,4) END) valleyyears
    FROM exclusive GROUP BY mon ORDER BY mon"""
    for tid,name in sorted(eligible.items()):
        # Conflicting synonyms are not silently normalized. Nothing about excluded taxa is exported.
        observed={r[0] for r in db.execute('SELECT DISTINCT name FROM observations WHERE taxon_id=?',(tid,))}
        if observed!={name}:continue
        months=[]
        for m,n,y,amb,ar,ay,vr,vy in db.execute(q,(tid,*years)):
            if not 1<=m<=12 or n<MIN_DAYS or y<MIN_YEARS:continue
            months.append({'month':m,'band':band(n),'areaHint':area_hint(n,amb,ar,ay,vr,vy)})
        if months:result.append({'taxonId':tid,'name':name,'months':months})
    return sorted(result,key=lambda x:x['name'].casefold())
def notice_present():
    html=(ROOT/'docs/faltkarta/index.html').read_text(encoding='utf-8')
    m=re.search(r'Genom att använda denna applikation[^<]*',html)
    return bool(m and hashlib.sha256(m[0].encode()).hexdigest()==TERMS_NOTICE_SHA and all(x in html for x in (TERMS,SOS_METADATA,DATASET_LICENSE,'https://www.artportalen.se/')))
def build(db,db_sha,review,rights,now):
    if not notice_present():raise ValueError('Required attribution and terms notice missing from companion')
    validate_rights(rights,now);eligible=validate_taxa_review(review,db_sha,now)
    meta=dict(db.execute('SELECT key,value FROM meta'))
    expected={'schema':'2','geometry_sha':GEOMETRY_SHA,'boundary':BOUNDARY,'source':SOURCE,'historical_end':HIST_END,'source_filter':FILTER}
    if any(meta.get(k)!=v for k,v in expected.items()):raise ValueError('Source/geometry/filter identity mismatch')
    if db.execute('PRAGMA integrity_check').fetchone()[0]!='ok' or db.execute('PRAGMA foreign_key_check').fetchall():raise ValueError('Historical database integrity not verified')
    hist=status(db);years=full_years(db)
    if not hist['complete'] or len(years)<MIN_YEARS:raise ValueError('Historical interval coverage incomplete; no output')
    intervals=hist['completedIntervals']
    oldest=min(instant(x['queriedAt']) for x in intervals);latest=max(instant(x['completedAt']) for x in intervals)
    if not oldest<=latest<=now:raise ValueError('Invalid historical source retrieval timestamps')
    rows=aggregate(db,eligible,years)
    return {'schemaVersion':1,'boundaryVersion':BOUNDARY,'status':'ready' if rows else 'limited','reason':'verified-coarse-bands' if rows else 'no-supported-reviewed-cells',
      'source':{'providerId':1,'layer':'SOS:SpeciesObservations','licenseUrl':DATASET_LICENSE,'termsUrl':TERMS,'sourceUrl':SOURCE},
      'coverage':{'firstYear':years[0],'lastYear':years[-1],'completeYears':len(years),'completedBatches':hist['partitionCounts']['complete'],'acceptedRecords':hist['data']['accepted'],'retrievedFrom':oldest.isoformat().replace('+00:00','Z'),'retrievedTo':latest.isoformat().replace('+00:00','Z')},
      'generatedAt':now.isoformat().replace('+00:00','Z'),'rows':rows}
def main():
    p=argparse.ArgumentParser();p.add_argument('--db',required=True);p.add_argument('--expected-db-sha256',required=True);p.add_argument('--source-review',required=True);p.add_argument('--taxa-review',required=True);p.add_argument('--output',required=True);a=p.parse_args()
    path,rights,review,out=map(private_path,[a.db,a.source_review,a.taxa_review,a.output])
    if len({path,rights,review,out})!=4 or out.exists() or out.is_symlink():raise ValueError('Separate fresh private review output required')
    if not path.is_file() or any(pathlib.Path(str(path)+x).exists() for x in ('-wal','-shm','-journal')) or digest(path)!=a.expected_db_sha256:raise ValueError('Exact immutable historical snapshot required')
    now=dt.datetime.now(UTC)
    with closing(sqlite3.connect(path.as_uri()+'?mode=ro&immutable=1',uri=True)) as db:
        db.row_factory=sqlite3.Row;db.execute('PRAGMA query_only=ON')
        candidate=build(db,a.expected_db_sha256,json.loads(review.read_text()),json.loads(rights.read_text()),now)
    if digest(path)!=a.expected_db_sha256:raise ValueError('Private historical snapshot changed during aggregation')
    # Reuse the already reviewed exclusive 0600 writer, including inode-guarded cleanup.
    exclusive_private_receipt(out,candidate)
    print(json.dumps({'status':candidate['status'],'species':len(candidate['rows']),'notPublished':True}))
if __name__=='__main__':main()
