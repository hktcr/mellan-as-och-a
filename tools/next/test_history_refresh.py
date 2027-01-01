import datetime as dt, pathlib,tempfile,unittest,sqlite3
from history_import import connect,ingest,status
from next_candidates import UTC
from history_refresh import modified_plan,year_plan,apply_plan,source_watermark
from test_next import feature, result, FakeRegion
class R(FakeRegion):
 bounds=(12,14,55,57)
class RefreshTests(unittest.TestCase):
 def setUp(self):
  self.t=tempfile.TemporaryDirectory();self.db=connect(pathlib.Path(self.t.name)/'private.sqlite')
  for b in self.db.execute('SELECT * FROM batches ORDER BY lo').fetchall():
   rows=[feature('old','2026-01-01')] if b['lo']=='2026-01-01' else []
   ingest(self.db,R(),b['lo'],b['hi'],b['id'],lambda *_:(result(len(rows),rows),'0'*64))
  self.db.execute("UPDATE batches SET queried_at='2027-01-01T00:00:00Z'");self.db.commit()
 def tearDown(self):self.db.close();self.t.cleanup()
 def test_modified_overlap_and_changed_interval(self):
  f=feature('old','2025-01-03');f['properties']['modified']='2027-01-01T01:00:00Z'
  p=modified_plan(self.db,R(),dt.datetime(2027,1,1,2,tzinfo=UTC),lambda c,n:(result(1,[f]),'0'*64))
  self.assertEqual(p['from'],'2026-12-30T00:00:00Z');self.assertEqual(len(p['targetBatchIds']),2)
  res=apply_plan(self.db,R(),p,lambda r,lo,hi,n:(result(1,[f]) if lo=='2025-01-01' else result(0), '1'*64))
  self.assertEqual(res['acceptedAfter'],1);self.assertEqual(res['oldAffectedRowsChanged'],1);self.assertEqual(source_watermark(self.db).hour,2)
 def test_year_recheck_removes_missing_and_keeps_watermark(self):
  p=year_plan(self.db,2026)
  res=apply_plan(self.db,R(),p,lambda *_:(result(0),'b'*64))
  self.assertEqual(res['oldAffectedRowsNoLongerAccepted'],1);self.assertEqual(res['acceptedAfter'],0);self.assertEqual(source_watermark(self.db).hour,0)
 def test_partial_response_stops(self):
  with self.assertRaises(ValueError):modified_plan(self.db,R(),dt.datetime(2027,1,1,2,tzinfo=UTC),lambda *_:(result(3,[feature('old')]),'0'*64))
if __name__=='__main__':unittest.main(verbosity=2)
