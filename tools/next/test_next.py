"""Synthetic tests only; no real observations or publication requests."""
import datetime as dt, hashlib, json, sqlite3, tempfile, unittest
from pathlib import Path
try:
    from osgeo import ogr as _ogr
    HAS_GDAL=True
except ImportError:
    HAS_GDAL=False
from history_import import connect, ingest, midpoint, status, accept, Region, BOUNDARY, GEOMETRY_SHA, LIMIT, source_dates
from next_candidates import build as real_build, rank, full_years, validate_crosses, register_live_snapshot, register_verified_live, public_snapshot_checks, UTC, TZ, namekey, validate_source_review, verify_live, reconcile_public, TERMS, DATASET, DATASET_LICENSE, SOS_METADATA, CAPABILITIES, ROOT, source_notice_present
def t(s):return dt.datetime.fromisoformat(s.replace('Z','+00:00'))
def cross_doc(now,rows=()):
    return {'schemaVersion':2,'year':2027,'boundaryVersion':BOUNDARY,'verified':True,'completeFrom':'2027-01-01','completeThrough':now.isoformat(),'authority':'owner-confirmed','sourceRevision':'SYNTHETIC-ONLY','evidence':'SYNTHETIC-ONLY','crosses':list(rows)}
def review(now):return {'schemaVersion':3,'termsUrl':TERMS,'termsLastChanged':'2022-10-11','scope':'public-wfs-derived-candidate-scores','providerId':1,'layer':'SOS:SpeciesObservations','datasetId':DATASET,'datasetLicense':DATASET_LICENSE,'datasetMetadata':SOS_METADATA,'serviceDecision':'published-normal-use','capabilitiesUrl':CAPABILITIES,'capabilitiesSHA256':'0'*64,'fees':'NONE','accessConstraints':'NONE','termsNotice':'2022-10-11','reviewedAt':now.isoformat(),'evidence':'SYNTHETIC-ONLY'}
def build(db,now,cross_doc=None,hours=72):return real_build(db,now,cross_doc,hours,review(now))
FINDS=json.dumps({'schemaVersion':1,'year':2027,'boundaryVersion':BOUNDARY,'status':'not-imported','finds':[]}).encode()
PROOF={'runId':'1','indexSHA':'a'*64,'frontendSHA':'b'*64,'findsSHA':hashlib.sha256(FINDS).hexdigest()}
def cross(tid,name,date,when,verified,approved=True):
    return {'taxonId':tid,'name':name,'date':date,'occurredAt':when,'verifiedAt':verified,'publicCrossApproved':True,'publicHitApproved':approved}
def fake_data(db,complete=True):
    with db:
        db.execute("UPDATE batches SET status='complete',received=0,accepted=0,reasons='{}'" if complete else "UPDATE batches SET status='complete',received=0,accepted=0,reasons='{}' WHERE lo>='2021-01-01' AND hi<='2027-01-01'")
        i=0
        for y in range(2021,2027):
            bid=db.execute('SELECT id FROM batches WHERE lo=?',(f'{y}-01-01',)).fetchone()[0]
            for tax,name,days,track in [
                ('900001','TESTFÅGEL A',[1,2,3],'as'),('900002','TESTFÅGEL B',[1,2],'a'),
                ('900003','TESTFÅGEL C',[1],'both'),('900004','TESTFÅGEL D',[10],'a'),('900006','TESTFÅGEL F',[20],'as')]:
                for md in days:
                    i+=1;d=f'{y}-01-{md:02d}';db.execute('INSERT INTO observations VALUES(?,?,?,?,?,?)',(f'TEST_{i}',tax,name,d,track,bid))
            # Multiple records for A on the same day globally, and records in both tracks.
            for track in ('as','as','a','both'):
                i+=1;db.execute('INSERT INTO observations VALUES(?,?,?,?,?,?)',(f'TEST_{i}','900001','TESTFÅGEL A',f'{y}-01-01',track,bid))
        # Only one historical year -> no suggestion, despite many duplicate reports.
        bid=db.execute('SELECT id FROM batches WHERE lo=?',('2026-01-01',)).fetchone()[0]
        for j in range(15):
            i+=1;db.execute('INSERT INTO observations VALUES(?,?,?,?,?,?)',(f'TEST_{i}','900005','TESTFÅGEL E','2026-01-01','as',bid))
    # Synthetic batch receipts also reconcile, including empty and partial batches.
    with db:
        for b in db.execute("SELECT id FROM batches WHERE status='complete'").fetchall():
            count=db.execute('SELECT count(*) FROM observations WHERE batch_id=?',(b[0],)).fetchone()[0]
            db.execute("UPDATE batches SET reported=?,received=?,accepted=?,queried_at='2027-01-01T00:00:00Z',completed_at='2027-01-01T00:01:00Z',response_sha=? WHERE id=?",(count,count,count,'0'*64,b[0]))
class FakeRegion:
    def locate(self,*args):return ('as',None)
def feature(id,date='2026-01-01',tax=900001,track='as'):
    return {'properties':{'dataProviderId':1,'isPresentObservation':True,'organismGroup':'Fåglar','occurrenceId':f'urn:lsid:artportalen.se:test:{id}','dyntaxaTaxonId':tax,'vernacularName':'TESTFÅGEL','startDate':date,'endDate':date,'isNaturalOccurrence':True,'isUncertainIdentification':False,'taxonCategory':'Art','decimalLongitude':0.0,'decimalLatitude':0.0,'coordinateUncertaintyInMeters':0}}
def result(match,features=()):return {'numberMatched':match,'features':list(features)}
class NextTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(); self.db=connect(Path(self.temp.name)/'private.sqlite');self.now=t('2027-01-02T10:00:00Z')
    def tearDown(self):self.db.close();self.temp.cleanup()
    def seed(self,complete=True):fake_data(self.db,complete)
    @unittest.skipUnless(HAS_GDAL,'GDAL/osgeo missing; real geometry gate NOT validated')
    def test_real_boundary_hash_and_area(self):
        r=Region();self.assertAlmostEqual(r.total.GetArea()/1e6,389.6158,places=3);self.assertEqual(r.locate(0,0,0)[1],'outside');self.assertEqual(r.locate(13.04,56.13,None)[1],'unknown_uncertainty')
    def test_utc_all_day_records_use_swedish_calendar_date(self):
        for start,end,expected in [('2026-07-03T22:00:00Z','2026-07-04T21:59:59Z','2026-07-04'),('2025-12-31T23:00:00Z','2026-01-01T22:59:59Z','2026-01-01')]:
            f=feature('a');f['properties']['startDate']=start;f['properties']['endDate']=end
            row,reason=accept(FakeRegion(),f,'2026-01-01','2027-01-01');self.assertIsNone(reason);self.assertEqual(row[3],expected)
        f=feature('a');f['properties']['startDate']='2026-12-31T23:10:00Z';f['properties']['endDate']='2026-12-31T23:20:00Z'
        self.assertEqual(accept(FakeRegion(),f,'2026-01-01','2027-01-01')[1],'outside_historical_years')
        f['properties']['startDate']='2026-07-01T22:00:00Z';f['properties']['endDate']='2026-07-05T21:59:59Z'
        self.assertEqual(accept(FakeRegion(),f,'2026-01-01','2027-01-01')[1],'multi_day_local')
        with self.assertRaises(ValueError):source_dates('2026-01-01T00:00:00')
    def test_source_cap_splits_without_committing_rows(self):
        b=self.db.execute("SELECT * FROM batches WHERE lo='2026-01-01'").fetchone()
        self.assertEqual(ingest(self.db,FakeRegion(),b['lo'],b['hi'],b['id'],lambda *_:(result(LIMIT), '0'*64)),'split')
        self.assertEqual(self.db.execute('SELECT count(*) FROM observations').fetchone()[0],0)
        self.assertEqual(self.db.execute("SELECT status FROM batches WHERE id=?",(b['id'],)).fetchone()[0],'split')
    def test_capped_one_day_fails(self):
        with self.assertRaises(ValueError):midpoint('2026-01-01','2026-01-02')
    def test_truncated_or_drifting_result_fail_closed(self):
        b=self.db.execute("SELECT * FROM batches WHERE lo='2026-01-01'").fetchone()
        def fetch(_,lo,hi,count):return (result(3,[feature('A')]) if count==1 else result(2,[feature('A'),feature('B')]), '1'*64)
        with self.assertRaises(ValueError):ingest(self.db,FakeRegion(),b['lo'],b['hi'],b['id'],fetch)
        self.assertEqual(self.db.execute('SELECT count(*) FROM observations').fetchone()[0],0)
    def test_duplicates_same_response_fail_closed(self):
        b=self.db.execute("SELECT * FROM batches WHERE lo='2026-01-01'").fetchone()
        def fetch(_,lo,hi,count):return (result(2,[feature('A')]*count), '1'*64)
        with self.assertRaises(ValueError):ingest(self.db,FakeRegion(),b['lo'],b['hi'],b['id'],fetch)
    def test_source_id_moved_across_partitions_never_double_counts(self):
        b=self.db.execute("SELECT * FROM batches WHERE lo='2026-01-01'").fetchone()
        ingest(self.db,FakeRegion(),b['lo'],b['hi'],b['id'],lambda *_:(result(1,[feature('same','2026-02-01')]),'0'*64))
        other=self.db.execute("SELECT * FROM batches WHERE lo='2025-01-01'").fetchone()
        with self.assertRaises(ValueError):ingest(self.db,FakeRegion(),other['lo'],other['hi'],other['id'],lambda *_:(result(1,[feature('same','2025-02-01')]),'1'*64))
        self.assertEqual(self.db.execute('SELECT count(*) FROM observations').fetchone()[0],1)
    def test_excludes_uncertain_and_non_species(self):
        f=feature('a');f['properties']['isUncertainIdentification']=True;self.assertEqual(accept(FakeRegion(),f,'2026-01-01','2027-01-01')[1],'uncertain_identification')
        f['properties']['isUncertainIdentification']=False;f['properties']['taxonCategory']='Underart';self.assertEqual(accept(FakeRegion(),f,'2026-01-01','2027-01-01')[1],'non_species')
    def test_no_years_no_ranking(self):self.assertEqual(build(self.db,self.now,cross_doc(self.now))['candidates'],[])
    def test_no_verified_checklist_no_candidates(self):self.seed();self.assertEqual(build(self.db,self.now)['reason'],'crosses-not-verified');self.assertEqual(build(self.db,self.now)['candidates'],[])
    def test_complete_years_and_overlapping_day_dedup(self):
        self.seed();years=full_years(self.db);self.assertEqual(years,list(range(2021,2027)))
        r=rank(self.db,dt.date(2027,1,1),{},years,True)
        self.assertEqual([c['taxonId'] for c in r],['900001','900002','900003'])
        self.assertEqual(r[0]['score'],6*(30+29+28)) # duplicate reports and overlapping tracks counted once per full date
        self.assertEqual(r[0]['areaHint'],'as');self.assertEqual(r[1]['areaHint'],'a');self.assertIsNone(r[2]['areaHint'])
        self.assertNotIn('900005',[c['taxonId'] for c in r])
    def test_two_track_views_and_union_unique_date(self):
        self.seed()
        a=self.db.execute("SELECT count(*) FROM track_ridge WHERE taxon_id='900001'").fetchone()[0]
        b=self.db.execute("SELECT count(*) FROM track_valley WHERE taxon_id='900001'").fetchone()[0]
        u=self.db.execute("SELECT count(*) FROM track_total WHERE taxon_id='900001'").fetchone()[0]
        self.assertEqual((a,b,u),(18,6,18));self.assertLess(u,a+b)
    def test_incomplete_partition_not_claimed_complete(self):
        self.seed(False);self.assertFalse(status(self.db)['complete']);self.assertGreater(len(status(self.db)['gaps']),0)
    def test_partial_history_no_region_hint(self):
        self.seed(False);r=build(self.db,t('2027-01-01T08:00:00Z'),cross_doc(t('2027-01-01T08:00:00Z')))
        self.assertEqual(r['status'],'limited');self.assertEqual(len(r['candidates']),3);self.assertTrue(all(c['areaHint'] is None for c in r['candidates']))
    def test_swedish_tie_breaking(self):
        self.assertEqual(sorted(['Örn','Ärla','Åke','Zebra','And'],key=namekey),['And','Zebra','Åke','Ärla','Örn'])
    def test_year_end_no_january_bleed(self):
        self.seed();n=t('2027-12-31T10:00:00Z');s=build(self.db,n,cross_doc(n));self.assertEqual(s['endDay'],'2027-12-31');self.assertEqual(s['candidates'],[])
        n=t('2027-12-31T23:30:00Z');self.assertEqual(build(self.db,n)['status'],'wrong-year')
    def test_checklist_refuses_future_and_unverified(self):
        with self.assertRaises(ValueError):validate_crosses(cross_doc(self.now,[cross('900001','TESTFÅGEL A','2027-01-03',None,'2027-01-03T09:00:00Z')]),self.now)
        d=cross_doc(self.now);d['verified']=False
        with self.assertRaises(ValueError):validate_crosses(d,self.now)
    def publish(self):
        n=t('2027-01-01T08:00:00Z');snap=build(self.db,n,cross_doc(n));body=json.dumps(snap).encode();h=hashlib.sha256(body).hexdigest()
        register_live_snapshot(self.db,body,h,'a'*40,t('2027-01-01T08:05:00Z'),PROOF,cross_doc(n),review(n),FINDS);return snap
    def register(self,snap,seen,doc,commit='b'*40,proof=PROOF):
        body=json.dumps(snap).encode();h=hashlib.sha256(body).hexdigest()
        return register_live_snapshot(self.db,body,h,commit,seen,proof,doc,review(t(snap['generatedAt'])),FINDS)
    def test_delayed_release_starts_72h_at_actual_proof_even_if_verified_days_earlier(self):
        self.seed();self.publish()
        observed=cross('900001','TESTFÅGEL A','2027-01-02',None,'2027-01-02T09:00:00Z')
        n=t('2027-01-06T08:00:00Z');doc=cross_doc(n,[observed])
        first=build(self.db,n,doc);self.assertIsNone(first['hits'][0]['expiresAt'])
        seen=n+dt.timedelta(hours=3)
        self.assertTrue(self.register(first,seen,doc))
        stored=self.db.execute('SELECT recognized_at,expires_at FROM hits').fetchone()
        self.assertEqual(tuple(stored),('2027-01-06T11:00:00Z','2027-01-09T11:00:00Z'))
        self.assertFalse(self.register(first,seen+dt.timedelta(minutes=2),doc))
        later=t('2027-01-08T10:00:00Z');rebuilt=build(self.db,later,cross_doc(later,[observed]),hours=1)
        self.assertEqual(rebuilt['hits'][0]['recognizedAt'],stored[0]);self.assertEqual(rebuilt['hits'][0]['expiresAt'],stored[1])
        later=t('2027-01-09T11:00:00Z');self.assertEqual(build(self.db,later,cross_doc(later,[observed]),hours=336)['hits'],[])
    def test_register_live_with_two_hits_and_three_new_candidates_is_atomic(self):
        self.seed();self.publish()
        n=t('2027-01-01T10:00:00Z');rows=[cross(tid,name,'2027-01-01','2027-01-01T09:00:00Z','2027-01-01T09:30:00Z') for tid,name in [('900001','TESTFÅGEL A'),('900002','TESTFÅGEL B')]]
        doc=cross_doc(n,rows);snap=build(self.db,n,doc)
        self.assertEqual((len(snap['hits']),len(snap['candidates'])),(2,3))
        self.assertTrue(all(h['recognizedAt'] is None for h in snap['hits']))
        counts=lambda:[self.db.execute('SELECT count(*) FROM '+table).fetchone()[0] for table in ['publication_proofs','publications','hits','hit_publication_proofs']]
        before=counts()
        with self.db:self.db.execute("CREATE TRIGGER fail_second_hit BEFORE INSERT ON hits WHEN NEW.taxon_id='900001' BEGIN SELECT RAISE(ABORT,'synthetic write failure'); END")
        with self.assertRaises(sqlite3.IntegrityError):self.register(snap,n,doc)
        self.assertEqual(counts(),before)
        self.assertEqual(build(self.db,n,doc),snap)
        with self.db:self.db.execute('DROP TRIGGER fail_second_hit')
        seen=n+dt.timedelta(minutes=15)
        self.assertTrue(self.register(snap,seen,doc))
        self.assertEqual(counts(),[before[0]+1,before[1]+3,before[2]+2,before[3]+2])
        self.assertFalse(self.register(snap,seen+dt.timedelta(minutes=1),doc))
        self.assertEqual(counts(),[before[0]+1,before[1]+3,before[2]+2,before[3]+2])
        # A candidate newly shown with these hits later becomes a hit too.
        next_tid=snap['candidates'][0]['taxonId'];next_name=snap['candidates'][0]['name']
        later=n+dt.timedelta(hours=1);r=cross(next_tid,next_name,'2027-01-01','2027-01-01T10:30:00Z','2027-01-01T10:45:00Z')
        after=build(self.db,later,cross_doc(later,[*rows,r]))
        self.assertEqual(len(after['hits']),3)
        self.assertTrue(any(h['taxonId']==next_tid and h['recognizedAt'] is None for h in after['hits']))
    def test_register_verified_live_path_with_hits_and_exact_files(self):
        self.seed();self.publish()
        n=t('2027-01-01T10:00:00Z');r=cross('900001','TESTFÅGEL A','2027-01-01','2027-01-01T09:00:00Z','2027-01-01T09:30:00Z')
        doc=cross_doc(n,[r]);s=build(self.db,n,doc);body=json.dumps(s).encode();h=hashlib.sha256(body).hexdigest();commit='c'*40
        def fetch(url):
            if '/commits/main' in url:return json.dumps({'sha':commit}).encode()
            if '/actions/runs' in url:return json.dumps({'workflow_runs':[{'id':123,'head_sha':commit,'path':'dynamic/pages/pages-build-deployment','status':'completed','conclusion':'success'}]}).encode()
            if 'finds.json' in url:return FINDS
            if 'next.json' in url:return body
            if 'next-on-turn.mjs' in url:return b"fetch('./data/next.json')"
            return (ROOT/'docs/index.html').read_bytes()
        seen=n+dt.timedelta(minutes=10)
        self.assertTrue(register_verified_live(self.db,commit,h,doc,review(n),fetch,lambda:seen))
        self.assertEqual(self.db.execute('SELECT count(*) FROM publications WHERE commit_id=?',(commit,)).fetchone()[0],3)
        self.assertEqual(self.db.execute('SELECT recognized_at FROM hits').fetchone()[0],'2027-01-01T10:10:00Z')
        self.assertFalse(register_verified_live(self.db,commit,h,doc,review(n),fetch,lambda:seen+dt.timedelta(minutes=1)))
    def test_failed_or_stale_live_confirmation_never_starts_clock(self):
        self.seed();self.publish()
        n=t('2027-01-01T10:00:00Z');r=cross('900001','TESTFÅGEL A','2027-01-01',None,'2027-01-01T09:30:00Z')
        # Same day without exact chronology is not eligible; use actual known time.
        r['occurredAt']='2027-01-01T09:00:00Z';doc=cross_doc(n,[r]);s=build(self.db,n,doc)
        with self.assertRaises(ValueError):self.register(s,n+dt.timedelta(hours=6),doc)
        with self.assertRaises(ValueError):self.register(s,n,doc,proof={**PROOF,'findsSHA':'0'*64})
        self.assertEqual(self.db.execute('SELECT count(*) FROM hits').fetchone()[0],0)
        later=n+dt.timedelta(minutes=5)
        self.assertIsNone(build(self.db,later,cross_doc(later,[r]))['hits'][0]['recognizedAt'])
    def test_hit_and_fill_from_actual_prior_publication(self):
        self.seed();self.publish()
        n=t('2027-01-01T10:00:00Z');r=cross('900001','TESTFÅGEL A','2027-01-01','2027-01-01T09:00:00Z','2027-01-01T09:30:00Z')
        s=build(self.db,n,cross_doc(n,[r]),hours=2)
        self.assertEqual([h['taxonId'] for h in s['hits']],['900001']);self.assertEqual([c['taxonId'] for c in s['candidates']],['900002','900003','900004'])
        self.assertEqual(self.db.execute('SELECT count(*) FROM hits').fetchone()[0],0) # local build is read-only
        self.register(s,n,cross_doc(n,[r]))
        later=t('2027-01-01T13:00:00Z');self.assertEqual(build(self.db,later,cross_doc(later,[r]),hours=2)['hits'],[])
        self.assertEqual(self.db.execute('SELECT count(*) FROM hits').fetchone()[0],1)
        self.assertEqual(build(self.db,later,cross_doc(later,[r]),hours=72)['hits'],[]) # config changes do not resurrect expired hits
    def test_no_retroactive_hit_same_day_or_before_publication(self):
        self.seed();self.publish()
        n=t('2027-01-01T10:00:00Z')
        r=cross('900001','TESTFÅGEL A','2027-01-01','2027-01-01T07:00:00Z','2027-01-01T09:30:00Z')
        self.assertEqual(build(self.db,n,cross_doc(n,[r]))['hits'],[])
        r['occurredAt']=None
        self.assertEqual(build(self.db,n,cross_doc(n,[r]))['hits'],[])
        self.assertNotIn('900001',[c['taxonId'] for c in build(self.db,n,cross_doc(n,[r]))['candidates']])
    def test_no_hit_without_prior_publication_or_public_approval(self):
        self.seed()
        n=t('2027-01-01T10:00:00Z');r=cross('900001','TESTFÅGEL A','2027-01-01','2027-01-01T09:00:00Z','2027-01-01T09:30:00Z')
        self.assertEqual(build(self.db,n,cross_doc(n,[r]))['hits'],[])
        self.publish();r['publicHitApproved']=False;s=build(self.db,n,cross_doc(n,[r]));self.assertEqual(s['hits'],[]);self.assertNotIn('900001',[c['taxonId'] for c in s['candidates']])
    def test_date_only_later_day_proves_order(self):
        self.seed();self.publish()
        n=t('2027-01-02T10:00:00Z');r=cross('900001','TESTFÅGEL A','2027-01-02',None,'2027-01-02T09:00:00Z')
        self.assertEqual(len(build(self.db,n,cross_doc(n,[r]))['hits']),1)
    def test_public_schema_rejects_private_fields_and_fake_evidence(self):
        self.seed();s=self.publish();s['candidates'][0]['privateLat']=42
        with self.assertRaises(ValueError):public_snapshot_checks(s)
        with self.assertRaises(ValueError):register_live_snapshot(self.db,b'{}','b'*64,'a'*40,self.now,PROOF,cross_doc(self.now),review(self.now),FINDS)
    def test_public_schema_rejects_hidden_coordinates_in_coverage(self):
        self.seed();s=build(self.db,self.now,cross_doc(self.now));s['coverage']['rawCoordinates']=[0,0]
        with self.assertRaises(ValueError):public_snapshot_checks(s)
    def test_resume_preserves_completed_batch(self):
        b=self.db.execute("SELECT * FROM batches WHERE lo='2026-01-01'").fetchone()
        def fetch(_,lo,hi,count):return result(1,[feature('a')]),'0'*64
        ingest(self.db,FakeRegion(),b['lo'],b['hi'],b['id'],fetch)
        self.assertEqual(self.db.execute('SELECT count(*) FROM observations').fetchone()[0],1)
        self.assertEqual(status(self.db)['partitionCounts']['complete'],1)
    def test_verified_source_and_fresh_authoritative_list_are_required(self):
        self.seed()
        self.assertEqual(real_build(self.db,self.now,cross_doc(self.now))['reason'],'source-use-unverified')
        d=cross_doc(self.now-dt.timedelta(hours=7))
        with self.assertRaises(ValueError):build(self.db,self.now,d)
        for k in ('evidence','sourceRevision'):
            bad=cross_doc(self.now);bad[k]=''
            with self.assertRaises(ValueError):build(self.db,self.now,bad)
    def test_source_notice_exact_visible_attribution(self):
        h=(ROOT/'docs/index.html').read_bytes();self.assertTrue(source_notice_present(h))
        self.assertFalse(source_notice_present(h.replace(b'id="next-terms"',b'id="removed"')))
        self.assertFalse(source_notice_present(h.replace(TERMS.encode(),b'https://example.invalid/')))
    def test_source_gate_rejects_cc0_alone_or_old_generic_attestation(self):
        self.seed()
        for key,val in [('serviceDecision','unknown'),('fees','EXTERNAL'),('accessConstraints','RESTRICTED'),('termsNotice','unknown'),('capabilitiesSHA256','invalid'),('evidence',''),('datasetLicense','CC0'),('providerId',9),('termsLastChanged','unknown')]:
            with self.assertRaises(ValueError):real_build(self.db,self.now,cross_doc(self.now),source_review={**review(self.now),key:val})
        with self.assertRaises(ValueError):validate_source_review({'schemaVersion':1,'approved':True},self.now)
        for doc in (None,cross_doc(self.now)):
            s=real_build(self.db,self.now,doc)
            self.assertIsNone(s['coverage']);self.assertEqual(s['candidates'],[]);self.assertEqual(s['hits'],[])
    def test_partial_parent_receipt_fail_closed(self):
        self.seed()
        self.db.execute("UPDATE batches SET accepted=999 WHERE lo='2026-01-01'")
        with self.assertRaises(ValueError):build(self.db,self.now,cross_doc(self.now))
    def test_hidden_cross_does_not_selectively_disappear(self):
        self.seed();n=t('2027-01-01T10:00:00Z')
        r=cross('900001','TESTFÅGEL A','2027-01-01','2027-01-01T09:00:00Z','2027-01-01T09:30:00Z',False);r['publicCrossApproved']=False
        s=build(self.db,n,cross_doc(n,[r]));self.assertEqual(s['reason'],'crosses-not-verified');self.assertEqual(s['candidates'],[])
    def test_legacy_publication_without_proof_impossible_hit(self):
        self.seed();n=t('2027-01-01T10:00:00Z')
        self.db.execute("INSERT INTO publications VALUES(?,?,?,?,?,?)",('0'*64,'900001','TESTFÅGEL A',2027,'2027-01-01T08:00:00Z','a'*40))
        r=cross('900001','TESTFÅGEL A','2027-01-01','2027-01-01T09:00:00Z','2027-01-01T09:30:00Z')
        self.assertEqual(build(self.db,n,cross_doc(n,[r]))['hits'],[])
    def test_snapshot_expiry_reason_and_hints_are_strict(self):
        self.seed();s=build(self.db,self.now,cross_doc(self.now))
        for k,v in [('reason','crosses-not-verified'),('validUntil',None),('day','2027-01-01'),('endDay','2027-01-02')]:
            bad={**s,k:v}
            with self.assertRaises(ValueError):public_snapshot_checks(bad)
        s=build(self.db,self.now,cross_doc(self.now))
        self.assertEqual(s['validUntil'],'2027-01-02T16:00:00Z')
    def test_publication_verifies_main_deploy_and_canonical_files(self):
        self.seed();s=build(self.db,self.now,cross_doc(self.now));body=json.dumps(s).encode();h=hashlib.sha256(body).hexdigest();commit='a'*40
        def mock(url):
            if '/commits/main' in url:return json.dumps({'sha':commit}).encode()
            if '/actions/runs' in url:return json.dumps({'workflow_runs':[{'id':123,'head_sha':commit,'path':'dynamic/pages/pages-build-deployment','status':'completed','conclusion':'success'}]}).encode()
            if 'finds.json' in url:return FINDS
            if 'next.json' in url:return body
            if 'next-on-turn.mjs' in url:return b"fetch('./data/next.json')"
            return (ROOT/'docs/index.html').read_bytes()
        self.assertEqual(verify_live(commit,h,mock)[0],body)
        for kind in ('failed-deploy','stale-live','wrong-main'):
            def bad(url):
                if kind=='failed-deploy' and '/actions/runs' in url:return b'{"workflow_runs":[]}'
                if kind=='stale-live' and url.startswith('https://hakankarlsson.se/') and 'next.json' in url:return b'{}'
                if kind=='wrong-main' and '/commits/main' in url:return b'{"sha":"wrong"}'
                return mock(url)
            with self.assertRaises(ValueError):verify_live(commit,h,bad)
    def test_dst_23_and_25_hour_full_days(self):
        for start,end,day in [('2026-03-28T23:00:00Z','2026-03-29T21:59:59Z','2026-03-29'),('2026-10-24T22:00:00Z','2026-10-25T22:59:59Z','2026-10-25')]:
            f=feature('dst');f['properties']['startDate']=start;f['properties']['endDate']=end
            self.assertEqual(accept(FakeRegion(),f,'2026-01-01','2027-01-01')[0][3],day)
    def test_public_find_contradicts_claimed_empty_list(self):
        f={'schemaVersion':1,'year':2027,'boundaryVersion':BOUNDARY,'status':'ready','finds':[{'taxonId':'900001','yearFirst':True,'name':'TESTFÅGEL A','date':'2027-01-01','verified':True,'visibility':'public'}]}
        with self.assertRaises(ValueError):reconcile_public({},f)
        r=cross('900001','TESTFÅGEL A','2027-01-01',None,'2027-01-01T09:00:00Z')
        reconcile_public(validate_crosses(cross_doc(self.now,[r]),self.now),f)
    @unittest.skipUnless(HAS_GDAL,'GDAL/osgeo missing; real geometry gate NOT validated')
    def test_observation_uncertainty_and_geographic_tracks_real_polygon_synthetic_points(self):
        from osgeo import ogr,osr
        r=Region();src=osr.SpatialReference();src.ImportFromEPSG(3006);src.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER);dst=osr.SpatialReference();dst.ImportFromEPSG(4326);dst.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER);tr=osr.CoordinateTransformation(src,dst)
        def pos(g):
            point=g.PointOnSurface();point.Transform(tr);return point.GetX(),point.GetY()
        for g,want in [(r.ridge.Difference(r.valley),'as'),(r.valley.Difference(r.ridge),'a'),(r.ridge.Intersection(r.valley),'both')]:
            x,y=pos(g);self.assertEqual(r.locate(x,y,0),(want,None));self.assertEqual(r.locate(x,y,100000)[1],'boundary_uncertain')
        self.assertEqual(r.locate(999,999,1)[1],'no_coordinate')
        self.assertEqual(r.locate(13,56,False)[1],'unknown_uncertainty')
    def test_public_proof_canonical_cache_and_second_head_guard(self):
        self.seed();s=build(self.db,self.now,cross_doc(self.now));body=json.dumps(s).encode();h=hashlib.sha256(body).hexdigest();commit='a'*40
        def mock(url):
            if '/commits/main' in url:return json.dumps({'sha':commit}).encode()
            if '/actions/runs' in url:return json.dumps({'workflow_runs':[{'id':123,'head_sha':commit,'path':'dynamic/pages/pages-build-deployment','status':'completed','conclusion':'success'}]}).encode()
            if 'finds.json' in url:return FINDS
            if 'next.json' in url:return b'{}' if url=='https://hakankarlsson.se/data/next.json' else body
            if 'next-on-turn.mjs' in url:return b"fetch('./data/next.json')"
            return (ROOT/'docs/index.html').read_bytes()
        with self.assertRaises(ValueError):verify_live(commit,h,mock)
    def test_hit_approval_revoked_suppresses_and_does_not_reappear_after_expiry(self):
        self.seed();self.publish()
        n=t('2027-01-01T10:00:00Z');r=cross('900001','TESTFÅGEL A','2027-01-01','2027-01-01T09:00:00Z','2027-01-01T09:30:01Z')
        s=build(self.db,n,cross_doc(n,[r]),hours=2);self.assertIsNone(s['hits'][0]['recognizedAt']);self.register(s,n,cross_doc(n,[r]))
        r['publicHitApproved']=False;self.assertEqual(build(self.db,n,cross_doc(n,[r]))['hits'],[])
        r['publicHitApproved']=True;n=t('2027-01-01T12:00:00Z');self.assertEqual(build(self.db,n,cross_doc(n,[r]),hours=72)['hits'],[])
if __name__=='__main__':unittest.main(verbosity=2)
