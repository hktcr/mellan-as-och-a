#!/usr/bin/env python3
"""Private, resumable public WFS importer. No credentials or raw coordinates on disk."""
from __future__ import annotations
import argparse, collections, datetime as dt, hashlib, json, math, os, pathlib, sqlite3, time, urllib.parse, urllib.request
from zoneinfo import ZoneInfo

BOUNDARY = "MASA-2027-FYRA-V1.0"
GEOMETRY_SHA = "a9097fc647d61d6dae55242d8b055d3e0068d44aea108de349939061c7824847"
SOURCE = "https://sosgeo.artdata.slu.se/geoserver/SOS/ows"
FIELDS = "occurrenceId,dataProviderId,isPresentObservation,organismGroup,dyntaxaTaxonId,taxonCategory,vernacularName,endDate,startDate,decimalLatitude,decimalLongitude,coordinateUncertaintyInMeters,isUncertainIdentification,isNaturalOccurrence,modified"
LIMIT = 5000 # returned and matched count capped by the service; equality is NOT proof of completion
HIST_END = "2027-01-01"
UTC = dt.timezone.utc
STOCKHOLM = ZoneInfo("Europe/Stockholm")
ROOT = pathlib.Path(__file__).resolve().parents[2]
def now(): return dt.datetime.now(UTC).isoformat()
def source_dates(s):
    # SOS supplies UTC Z timestamps. A normal Swedish all-day event can span two UTC dates.
    if not isinstance(s,str):raise ValueError("missing date")
    if len(s)==10:
        d=dt.date.fromisoformat(s).isoformat()
        return d,d
    x=dt.datetime.fromisoformat(s.replace('Z','+00:00'))
    if x.tzinfo is None:raise ValueError('Unspecified source timezone')
    return x.astimezone(UTC).date().isoformat(),x.astimezone(STOCKHOLM).date().isoformat()
def sha(b): return hashlib.sha256(b).hexdigest()
def _present(p):
    # lstat also sees broken symlinks and worktree .git files. Permission and
    # unexpected IO errors are not interpreted as "no repository".
    try:p.lstat();return True
    except (FileNotFoundError,NotADirectoryError):return False

def _check_private_location(p):
    if p.is_relative_to(ROOT) or any(part.casefold() in ('.git','docs') for part in p.parts):
        raise ValueError("Private database or input must be outside any repository and docs.")
    # Do not limit the check to ROOT.parent: sibling/remote worktrees, another
    # checkout, a parent repository or a bare Git repository are all unsafe.
    for ancestor in (p,*p.parents):
        if _present(ancestor/'.git'):
            raise ValueError("Private path is inside a Git repository/worktree.")
        if (_present(ancestor/'HEAD') and _present(ancestor/'objects')
            and (_present(ancestor/'refs') or _present(ancestor/'packed-refs'))):
            raise ValueError("Private path is inside a bare Git repository.")

def private_path(p):
    supplied=pathlib.Path(p).expanduser()
    lexical=pathlib.Path(os.path.abspath(supplied))
    resolved=supplied.resolve(strict=False)
    # Reject a repository alias in either direction, even when the other
    # spelling resolves outside it. Return only the checked canonical path.
    _check_private_location(lexical);_check_private_location(resolved)
    if supplied.is_symlink():raise ValueError("Private input or output must not be a symlink.")
    resolved.parent.mkdir(parents=True,exist_ok=True)
    if supplied.resolve(strict=False)!=resolved or resolved.resolve(strict=False)!=resolved or supplied.is_symlink():
        raise ValueError("Private path changed during validation.")
    _check_private_location(lexical);_check_private_location(resolved)
    return resolved
class Region:
    def __init__(self,path=ROOT/"docs/assets/omradesgrans-v1.geojson",expected=GEOMETRY_SHA):
        try:
            from osgeo import ogr, osr
        except ImportError as e:
            raise RuntimeError("GDAL/osgeo required for real geometry or WFS import; use a previously verified environment, no automatic install") from e
        ogr.UseExceptions(); osr.UseExceptions(); self.ogr=ogr
        blob=pathlib.Path(path).read_bytes()
        if sha(blob)!=expected: raise ValueError("Unverified project boundary hash")
        data=json.loads(blob)
        if set(f['properties']['id'] for f in data['features'])!={'as','a','mellanzon','total'}: raise ValueError('Wrong geometry layer')
        if any(f['properties'].get('boundary_version')!=BOUNDARY or f['properties'].get('status')!='faststalld' for f in data['features']): raise ValueError('Wrong boundary version')
        sr1=osr.SpatialReference();sr1.ImportFromEPSG(4326);sr1.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
        sr2=osr.SpatialReference();sr2.ImportFromEPSG(3006);sr2.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
        self.transform=osr.CoordinateTransformation(sr1,sr2)
        geo={f['properties']['id']:ogr.CreateGeometryFromJson(json.dumps(f['geometry'])) for f in data['features']}
        self.bounds=geo['total'].GetEnvelope() # minx,maxx,miny,maxy
        def polygonal(g):
            if not g.IsValid():g=g.MakeValid()
            paths=[]
            def extract(x):
                if x.GetGeometryName()=='POLYGON':paths.append(x.Clone())
                elif x.GetGeometryName() in ('MULTIPOLYGON','GEOMETRYCOLLECTION'):
                    for i in range(x.GetGeometryCount()):extract(x.GetGeometryRef(i))
            extract(g)
            if not paths:raise ValueError('Empty polygonal boundary')
            m=ogr.Geometry(ogr.wkbMultiPolygon)
            for item in paths:m.AddGeometry(item)
            if not m.IsValid():m=m.UnionCascaded()
            if not m.IsValid() or m.GetGeometryName() not in ('POLYGON','MULTIPOLYGON'):raise ValueError('Cannot verify polygonal region')
            return m
        def project(g):
            g=g.Clone();g.Transform(self.transform)
            original=g.GetArea();g=polygonal(g)
            if abs(g.GetArea()-original)>100:raise ValueError('Repair changed geometry area substantially')
            return g
        self.total=project(geo['total']);self.ridge=project(geo['as']);self.valley=polygonal(project(geo['a']).Union(project(geo['mellanzon'])))
        if abs(self.total.GetArea()/1e6-389.6158)>.02 or abs(self.ridge.GetArea()/1e6-188.7333)>.02 or abs(self.valley.GetArea()/1e6-201.8599)>.02 or self.ridge.Union(self.valley).SymDifference(self.total).GetArea()>1:raise ValueError('Area mismatch')
        self.total_boundary=self.total.Boundary();self.ridge_boundary=self.ridge.Boundary();self.valley_boundary=self.valley.Boundary()
    def locate(self,lon,lat,unc):
        if isinstance(lon,bool) or isinstance(lat,bool) or not isinstance(lon,(int,float)) or not isinstance(lat,(int,float)) or not math.isfinite(lon) or not math.isfinite(lat) or not -180<=lon<=180 or not -90<=lat<=90:return None,'no_coordinate'
        if not isinstance(unc,(int,float)) or isinstance(unc,bool) or not math.isfinite(unc) or unc<0:return None,'unknown_uncertainty'
        p=self.ogr.Geometry(self.ogr.wkbPoint);p.AddPoint_2D(lon,lat);p.Transform(self.transform)
        if not self.total.Intersects(p):return None,'outside'
        if p.Distance(self.total_boundary)<unc:return None,'boundary_uncertain'
        a=self.ridge.Intersects(p);b=self.valley.Intersects(p)
        if p.Distance(self.ridge_boundary)<unc or p.Distance(self.valley_boundary)<unc:return 'uncertain',None
        return ('both' if a and b else 'as' if a else 'a' if b else 'uncertain'),None
def connect(path):
    p=private_path(path); existing=p.exists()
    db=sqlite3.connect(p,timeout=30);db.row_factory=sqlite3.Row
    os.chmod(p,0o600)
    db.execute('PRAGMA foreign_keys=ON')
    db.executescript("""
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS batches(id INTEGER PRIMARY KEY,lo TEXT NOT NULL,hi TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',reported INTEGER,received INTEGER,accepted INTEGER,reasons TEXT,queried_at TEXT,completed_at TEXT,response_sha TEXT,error TEXT,hint INTEGER,UNIQUE(lo,hi));
CREATE TABLE IF NOT EXISTS observations(occurrence_id TEXT PRIMARY KEY,taxon_id TEXT NOT NULL,name TEXT NOT NULL,day TEXT NOT NULL,track TEXT NOT NULL CHECK(track IN ('as','a','both','uncertain')),batch_id INTEGER NOT NULL REFERENCES batches(id));
CREATE INDEX IF NOT EXISTS obs_taxon_day ON observations(taxon_id,day);
CREATE INDEX IF NOT EXISTS obs_batch ON observations(batch_id);
CREATE VIEW IF NOT EXISTS track_ridge AS SELECT DISTINCT taxon_id,day FROM observations WHERE track IN ('as','both');
CREATE VIEW IF NOT EXISTS track_valley AS SELECT DISTINCT taxon_id,day FROM observations WHERE track IN ('a','both');
CREATE VIEW IF NOT EXISTS track_overlap AS SELECT DISTINCT taxon_id,day FROM observations WHERE track='both';
CREATE VIEW IF NOT EXISTS track_total AS SELECT DISTINCT taxon_id,day FROM observations;
CREATE TABLE IF NOT EXISTS publications(snapshot_hash TEXT NOT NULL,taxon_id TEXT NOT NULL,name TEXT NOT NULL,year INTEGER NOT NULL,observed_at TEXT NOT NULL,commit_id TEXT NOT NULL,PRIMARY KEY(snapshot_hash,taxon_id));
CREATE TABLE IF NOT EXISTS publication_proofs(snapshot_hash TEXT PRIMARY KEY,commit_id TEXT NOT NULL,observed_at TEXT NOT NULL,run_id TEXT NOT NULL,frontend_sha TEXT NOT NULL,index_sha TEXT NOT NULL,finds_sha TEXT);
CREATE TABLE IF NOT EXISTS hits(year INTEGER NOT NULL,taxon_id TEXT NOT NULL,name TEXT NOT NULL,first_day TEXT NOT NULL,published_at TEXT NOT NULL,recognized_at TEXT NOT NULL,expires_at TEXT,PRIMARY KEY(year,taxon_id));
CREATE TABLE IF NOT EXISTS hit_publication_proofs(year INTEGER NOT NULL,taxon_id TEXT NOT NULL,snapshot_hash TEXT NOT NULL REFERENCES publication_proofs(snapshot_hash),PRIMARY KEY(year,taxon_id),FOREIGN KEY(year,taxon_id) REFERENCES hits(year,taxon_id));
""")
    if 'finds_sha' not in {r[1] for r in db.execute('PRAGMA table_info(publication_proofs)')}:
        with db:db.execute('ALTER TABLE publication_proofs ADD COLUMN finds_sha TEXT')
    if 'expires_at' not in {r[1] for r in db.execute('PRAGMA table_info(hits)')}:
        with db:db.execute('ALTER TABLE hits ADD COLUMN expires_at TEXT')
    expected={'schema':'2','geometry_sha':GEOMETRY_SHA,'boundary':BOUNDARY,'source':SOURCE,'historical_end':HIST_END,'source_filter':'Artportalen public positive birds bounding box; same Stockholm calendar day natural certain species; exact geometry + coordinate uncertainty'}
    with db:
        for k,v in expected.items():
            prior=db.execute('SELECT value FROM meta WHERE key=?',(k,)).fetchone()
            if prior and prior[0]!=v:raise ValueError('Database incompatible with current source/geometry')
            db.execute('INSERT OR IGNORE INTO meta VALUES(?,?)',(k,v))
        if not db.execute('SELECT 1 FROM batches LIMIT 1').fetchone():
            boundaries=['','1900-01-01','1950-01-01','1980-01-01','2000-01-01','2010-01-01','2020-01-01']+[f'{y}-01-01' for y in range(2021,2028)]
            db.executemany('INSERT INTO batches(lo,hi) VALUES(?,?)',zip(boundaries,boundaries[1:]))
    return db
def predicate(region,lo,hi):
    xmin,xmax,ymin,ymax=region.bounds
    c=f"dataProviderId = 1 AND organismGroup = 'Fåglar' AND isPresentObservation = true AND decimalLongitude >= {xmin-0.00001:.8f} AND decimalLongitude <= {xmax+0.00001:.8f} AND decimalLatitude >= {ymin-0.00001:.8f} AND decimalLatitude <= {ymax+0.00001:.8f}"
    if lo:c+=f" AND endDate >= '{lo}'"
    return c+f" AND endDate < '{hi}'"
def retrieve(region,lo,hi,count):
    return retrieve_filter(predicate(region,lo,hi),count)
def retrieve_filter(cql,count):
    params={'service':'WFS','version':'2.0.0','request':'GetFeature','typeName':'SOS:SpeciesObservations','CQL_Filter':cql,'count':str(count),'outputFormat':'application/json','propertyName':FIELDS}
    req=urllib.request.Request(SOURCE+'?'+urllib.parse.urlencode(params),headers={'User-Agent':'Mellan-as-och-a-historical-research/1.0'})
    with urllib.request.urlopen(req,timeout=100) as res:
        if res.status!=200 or 'json' not in res.headers.get('Content-Type','').lower():raise ValueError('Unexpected WFS response')
        data=res.read(18_000_001)
    if len(data)>18_000_000:raise ValueError('Batch exceeds byte limit')
    j=json.loads(data);fs=j.get('features');n=j.get('numberMatched')
    if j.get('type')!='FeatureCollection' or not isinstance(fs,list) or not isinstance(n,int) or n<0 or n>LIMIT or j.get('numberReturned')!=len(fs) or len(fs)>count:raise ValueError('Unverifiable WFS response counts')
    return j,sha(data)
def midpoint(lo,hi):
    a=dt.date.fromisoformat(lo) if lo else dt.date(1,1,1);b=dt.date.fromisoformat(hi)
    if (b-a).days<2:raise ValueError('Capped one-day batch; needs approved finer source partition')
    return (a+(b-a)//2).isoformat()
def accept(region,f,lo,hi):
    p=f.get('properties') or {}
    if p.get('dataProviderId')!=1 or p.get('isPresentObservation') is not True or p.get('organismGroup')!='Fåglar':raise ValueError('Source did not honor expected filter')
    ident=p.get('occurrenceId');tax=p.get('dyntaxaTaxonId');name=p.get('vernacularName')
    if not isinstance(ident,str) or not ident.lower().startswith('urn:lsid:artportalen.se:') or not isinstance(tax,int) or isinstance(tax,bool) or tax<=0 or not isinstance(name,str) or not name.strip():return None,'invalid_identity'
    try:_,a=source_dates(p.get('startDate'));source_end,b=source_dates(p.get('endDate'))
    except ValueError:return None,'invalid_date'
    if (lo and source_end<lo) or source_end>=hi:raise ValueError('Source returned out-of-partition date')
    if a!=b:return None,'multi_day_local'
    if a>=HIST_END:return None,'outside_historical_years'
    if p.get('taxonCategory')!='Art':return None,'non_species'
    if p.get('isNaturalOccurrence') is not True:return None,'non_natural_or_unknown'
    if p.get('isUncertainIdentification') is not False:return None,'uncertain_identification'
    track,reason=region.locate(p.get('decimalLongitude'),p.get('decimalLatitude'),p.get('coordinateUncertaintyInMeters'))
    if reason:return None,reason
    return (ident,str(tax),name.strip(),a,track),None
def ingest(db,region,lo,hi,batch,fetch=retrieve):
    time0=now()
    hint=db.execute('SELECT hint FROM batches WHERE id=?',(batch,)).fetchone()[0]
    initial_count=hint if isinstance(hint,int) and 0<hint<LIMIT else 1
    sample,sample_digest=fetch(region,lo,hi,initial_count)
    n=sample['numberMatched']
    if n==LIMIT:
        m=midpoint(lo,hi)
        with db:
            db.execute("UPDATE batches SET status='split',reported=?,queried_at=?,completed_at=?,error=NULL WHERE id=?",(n,time0,now(),batch))
            db.executemany('INSERT OR IGNORE INTO batches(lo,hi) VALUES(?,?)',[(lo,m),(m,hi)])
        return 'split'
    if len(sample['features'])==n:
        result,digest=sample,sample_digest
    else:
        time.sleep(.6);result,digest=fetch(region,lo,hi,n)
    if result['numberMatched']!=n or len(result['features'])!=n:raise ValueError('Source count changed or incomplete result; retry batch')
    records={};seen_source=set();reasons=collections.Counter()
    for f in result['features']:
        ident=(f.get('properties') or {}).get('occurrenceId')
        if not isinstance(ident,str) or ident in seen_source:raise ValueError('Missing or duplicate source ID inside response')
        seen_source.add(ident)
        row,reason=accept(region,f,lo,hi)
        if reason:reasons[reason]+=1
        else:records[row[0]]=row
    with db:
        # A completed batch is immutable. If a source ID moved between partitions, stop rather than double count.
        for row in records.values():
            other=db.execute('SELECT batch_id FROM observations WHERE occurrence_id=?',(row[0],)).fetchone()
            if other and other[0]!=batch:raise ValueError('Source ID moved across batches; reconcile source revisions before completion')
        db.execute('DELETE FROM observations WHERE batch_id=?',(batch,))
        db.executemany('INSERT INTO observations VALUES(?,?,?,?,?,?)',[(*r,batch) for r in records.values()])
        db.execute("UPDATE batches SET status='complete',reported=?,received=?,accepted=?,reasons=?,queried_at=?,completed_at=?,response_sha=?,error=NULL WHERE id=?",(n,n,len(records),json.dumps(reasons,sort_keys=True),time0,now(),digest,batch))
    return 'complete'
def status(db):
    rows=db.execute('SELECT * FROM batches WHERE status!="split" ORDER BY lo').fetchall();cursor='';gap=False
    for r in rows:
        if r['lo']!=cursor or (r['lo'] and r['hi']<=r['lo']):gap=True
        cursor=r['hi']
    complete=not gap and cursor==HIST_END and all(r['status']=='complete' for r in rows)
    # A label alone is not proof: reconcile the retained receipt with each actual batch.
    for r in rows:
        actual=db.execute('SELECT count(*) FROM observations WHERE batch_id=?',(r['id'],)).fetchone()[0]
        if r['status']=='complete':
            reasons=json.loads(r['reasons'] or '{}')
            if (r['reported']!=r['received'] or not isinstance(r['received'],int) or not 0<=r['received']<LIMIT or
                actual!=r['accepted'] or any(type(v) is not int or v<0 for v in reasons.values()) or
                r['received']!=actual+sum(reasons.values()) or not r['queried_at'] or not r['completed_at'] or
                not isinstance(r['response_sha'],str) or len(r['response_sha'])!=64 or
                any(c not in '0123456789abcdef' for c in r['response_sha'])):
                raise ValueError('Historical batch receipt inconsistent; no ranking until reconciled')
        elif actual:raise ValueError('Uncompleted historical batch contains accepted rows')
    if db.execute("SELECT 1 FROM observations o JOIN batches b ON b.id=o.batch_id WHERE b.status!='complete' LIMIT 1").fetchone():
        raise ValueError('Historical rows outside completed leaf batches')
    aggregate=collections.Counter()
    for r in rows:
        if r['reasons']:aggregate.update(json.loads(r['reasons']))
    stats=db.execute("SELECT count(*) AS accepted,count(distinct taxon_id) AS taxa,min(day) AS earliest,max(day) AS latest,count(distinct substr(day,1,4)) AS years FROM observations").fetchone()
    return {'complete':complete,'partitionCounts':dict(collections.Counter(r['status'] for r in rows)),'totalReturnedCompleted':sum(r['received'] or 0 for r in rows),'data':dict(stats),'tracks':{r[0]:r[1] for r in db.execute('SELECT track,count(*) FROM observations GROUP BY track')},'excluded':dict(aggregate),'gaps':[{'from':r['lo'] or None,'before':r['hi'],'status':r['status']} for r in rows if r['status']!='complete'],'completedIntervals':[{'from':r['lo'] or None,'before':r['hi'],'count':r['received'],'accepted':r['accepted'],'queriedAt':r['queried_at'],'completedAt':r['completed_at'],'responseSHA256':r['response_sha']} for r in rows if r['status']=='complete']}
def main():
    ap=argparse.ArgumentParser();ap.add_argument('--db',required=True);ap.add_argument('--max-batches',type=int,default=8);ap.add_argument('--status',action='store_true');ap.add_argument('--resume-errors',action='store_true');ap.add_argument('--plan-from',help='Reuse only disjoint interval boundaries and old counts as untrusted fetch-size hints, not records.');args=ap.parse_args()
    if not 1<=args.max_batches<=100:raise SystemExit('max-batches 1–100')
    region=Region();db=connect(args.db)
    if args.plan_from:
        if db.execute('SELECT count(*) FROM observations').fetchone()[0] or db.execute("SELECT 1 FROM batches WHERE status!='pending' LIMIT 1").fetchone():raise ValueError('Plan reuse requires a new empty database')
        old=sqlite3.connect(private_path(args.plan_from));old.row_factory=sqlite3.Row
        rows=old.execute("SELECT lo,hi,status,reported FROM batches WHERE status!='split' ORDER BY lo").fetchall();cursor=''
        for r in rows:
            if r['lo']!=cursor:raise ValueError('Old plan has gaps/overlaps')
            cursor=r['hi']
        if cursor!=HIST_END:raise ValueError('Old plan has wrong end')
        with db:
            db.execute('DELETE FROM batches')
            db.executemany('INSERT INTO batches(lo,hi,hint) VALUES(?,?,?)',[(r['lo'],r['hi'],r['reported'] if r['status']=='complete' else None) for r in rows])
        old.close()
    if args.status:print(json.dumps(status(db),ensure_ascii=False,indent=2));return
    if args.resume_errors:
        with db:db.execute("UPDATE batches SET status='pending' WHERE status='error'")
    for k in range(args.max_batches):
        batch=db.execute("SELECT * FROM batches WHERE status='pending' ORDER BY hi DESC,lo DESC LIMIT 1").fetchone()
        if not batch:break
        try:
            result=ingest(db,region,batch['lo'],batch['hi'],batch['id'])
            row=db.execute('SELECT reported,accepted FROM batches WHERE id=?',(batch['id'],)).fetchone()
            print(f"{batch['lo'] or 'ALL EARLIER'} – {batch['hi']}: {result}, matched={row[0]}, accepted={row[1]}",flush=True)
        except Exception as exc:
            error=type(exc).__name__+': '+str(exc)[:160]
            with db:db.execute("UPDATE batches SET status='error',error=?,queried_at=? WHERE id=?",(error,now(),batch['id']))
            print('Stopped on source error:',error,flush=True);break
        time.sleep(.8)
    print(json.dumps(status(db),ensure_ascii=False,indent=2))
if __name__=='__main__':main()
