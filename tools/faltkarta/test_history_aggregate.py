"""Synthetic only: in-memory schema, no actual historical DB, no network."""
import datetime as dt, json, sqlite3, unittest
import history_aggregate as a
from next_candidates import CAPABILITIES, DATASET, SOS_METADATA
UTC=dt.timezone.utc;NOW=dt.datetime(2027,1,1,10,tzinfo=UTC);SHA='a'*64
def fake_rights():
 return {'schemaVersion':3,'termsUrl':a.TERMS,'termsLastChanged':'2022-10-11','scope':a.SCOPE,'providerId':1,'layer':'SOS:SpeciesObservations','datasetId':DATASET,'datasetLicense':a.DATASET_LICENSE,'datasetMetadata':SOS_METADATA,'serviceDecision':'published-normal-use','capabilitiesUrl':CAPABILITIES,'capabilitiesSHA256':'b'*64,'fees':'NONE','accessConstraints':'NONE','termsNotice':'2022-10-11','reviewedAt':'2027-01-01T09:00:00Z','evidence':'SYNTHETIC source review'}
def fake_review():
 return {'schemaVersion':1,'boundaryVersion':a.BOUNDARY,'databaseSHA256':SHA,'reviewedAt':'2027-01-01T09:00:00Z','eligible':[{'taxonId':'900001','name':'TESTFÅGEL A','evidence':'SYNTHETIC safe'},{'taxonId':'900002','name':'TESTFÅGEL B','evidence':'SYNTHETIC safe'},{'taxonId':'900003','name':'TESTFÅGEL C','evidence':'SYNTHETIC safe'}]}
class AggregateTests(unittest.TestCase):
 def setUp(self):
  self.db=sqlite3.connect(':memory:');self.db.row_factory=sqlite3.Row
  self.db.executescript("""CREATE TABLE meta(key TEXT PRIMARY KEY,value TEXT);CREATE TABLE batches(id INTEGER PRIMARY KEY,lo TEXT,hi TEXT,status TEXT,reported INTEGER,received INTEGER,accepted INTEGER,reasons TEXT,queried_at TEXT,completed_at TEXT,response_sha TEXT);CREATE TABLE observations(occurrence_id TEXT PRIMARY KEY,taxon_id TEXT,name TEXT,day TEXT,track TEXT,batch_id INTEGER REFERENCES batches(id));""")
  self.db.executemany('insert into meta values(?,?)',{'schema':'2','geometry_sha':a.GEOMETRY_SHA,'boundary':a.BOUNDARY,'source':a.SOURCE,'historical_end':a.HIST_END,'source_filter':a.FILTER}.items())
  rows=[]
  def add(t,n,day,track,count=1):
   for _ in range(count):rows.append((f'SYNTH-ID-{len(rows)}',t,n,day,track,1))
  for y in range(2018,2023):
   for day in (1,2):add('900001','TESTFÅGEL A',f'{y}-01-{day:02d}','as',5)
   for day in (3,4):add('900001','TESTFÅGEL A',f'{y}-01-{day:02d}','a',4)
   # Both tracks on same dates: counted once total, cannot support area.
   for day in (1,2):add('900001','TESTFÅGEL A',f'{y}-03-{day:02d}','as');add('900001','TESTFÅGEL A',f'{y}-03-{day:02d}','a')
   add('900002','TESTFÅGEL B',f'{y}-01-01','both',30) # only five unique days
   for day in (1,2):add('900003','TESTFÅGEL C',f'{y}-01-{day:02d}','as')
   for day in (1,2):add('900004','TESTFÅGEL UNREVIEWED',f'{y}-01-{day:02d}','as')
  n=len(rows);self.db.execute('INSERT INTO batches VALUES(1,?,?,?,?,?,?,?,?,?,?)',('',a.HIST_END,'complete',n,n,n,'{}','2027-01-01T08:00:00Z','2027-01-01T08:10:00Z','0'*64))
  self.db.executemany('INSERT INTO observations VALUES(?,?,?,?,?,?)',rows);self.db.commit()
 def tearDown(self):self.db.close()
 def build(self,review=None,rights=None):return a.build(self.db,SHA,review or fake_review(),rights or fake_rights(),NOW)
 def test_dedup_band_and_both_support(self):
  x=self.build();rows={r['taxonId']:r for r in x['rows']}
  self.assertEqual(rows['900001']['months'],[{'month':1,'band':'10-24','areaHint':'both'},{'month':3,'band':'10-24','areaHint':None}])
  self.assertEqual(rows['900003']['months'],[{'month':1,'band':'10-24','areaHint':'as'}])
  self.assertNotIn('900002',rows);self.assertNotIn('900004',rows)
  raw=json.dumps(x);self.assertNotIn('SYNTH-ID',raw);self.assertNotIn('2018-01-01',raw);self.assertNotIn('UNREVIEWED',raw)
 def test_rights_scope_and_snapshot_gate(self):
  r=fake_rights();r['scope']='public-wfs-derived-candidate-scores'
  with self.assertRaises(ValueError):self.build(rights=r)
  t=fake_review();t['databaseSHA256']='b'*64
  with self.assertRaises(ValueError):self.build(review=t)
 def test_inconsistent_and_incomplete_receipts_rejected(self):
  self.db.execute("update batches set accepted=0")
  with self.assertRaises(ValueError):self.build()
  self.db.execute("delete from observations");self.db.execute("update batches set status='pending',accepted=NULL")
  with self.assertRaises(ValueError):self.build()
 def test_unreviewed_and_conflicting_taxonomy_hidden(self):
  self.db.execute("update observations set name='TEST ALIAS' where taxon_id='900003' and day like '2018-%'")
  rows={r['taxonId'] for r in self.build()['rows']};self.assertEqual(rows,{'900001'})
 def test_suppressed_area_and_threshold(self):
  self.assertIsNone(a.area_hint(30,15,10,5,5,3))
  self.assertIsNone(a.area_hint(12,0,9,5,3,3))
  self.assertEqual(a.area_hint(20,0,10,5,10,5),'both')
if __name__=='__main__':unittest.main()
