import datetime as dt, hashlib,json,pathlib,tempfile,unittest
from year_checklist import prepare
from history_import import BOUNDARY
UTC=dt.timezone.utc
class ChecklistTest(unittest.TestCase):
 def setUp(self):
  self.t=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.t.name);self.now=dt.datetime(2027,1,2,12,tzinfo=UTC)
 def tearDown(self):self.t.cleanup()
 def source(self,key,kind,doc):
  path=self.root/(key+'.json');path.write_text(json.dumps(doc))
  return {'sourceKey':key,'kind':kind,'path':str(path),'sha256':hashlib.sha256(path.read_bytes()).hexdigest()}
 def inv(self,brows=(),cs=(),decisions=()):
  s=[self.source('B','system-b',{'year':2027,'totalObservations':len(brows),'observations':list(brows)})]
  if cs:s.append(self.source('C','system-c',{'date':'2027-01-02','species':list(cs)}))
  return {'schemaVersion':1,'year':2027,'boundaryVersion':BOUNDARY,'completeFrom':'2027-01-01','completeThrough':self.now.isoformat(),'authority':'verified-private-register','evidence':'SYNTHETIC verification','sources':s,'excursionsCoverage':'SYNTHETIC complete','otherSourcesCoverage':'SYNTHETIC complete','decisions':list(decisions)}
 def b(self,id,date='2027-01-02'):
  return {'id':id,'startdatum':date,'artnamn':'TESTFÅGEL','starttid':'10:00'}
 def d(self,key,id='one',first=True,when=None,public=True,date='2027-01-02'):
  return {'sourceRow':key,'decision':'included','canonicalId':id,'taxonId':'900001','name':'TESTFÅGEL','date':date,'occurredAt':when,'verifiedAt':'2027-01-02T11:00:00Z','ownerObserved':True,'observerInside':True,'birdInside':False,'first':first,'publicCrossApproved':public,'publicHitApproved':public,'evidence':'SYNTHETIC only'}
 def test_empty_is_verified_only_with_complete_inventory(self):
  self.assertEqual(prepare(self.inv(),self.now)['crosses'],[])
  x=self.inv();x['otherSourcesCoverage']=''
  with self.assertRaises(ValueError):prepare(x,self.now)
 def test_same_canonical_duplicate_across_b_c(self):
  x=self.inv([self.b('1')],[{'name':'TESTFÅGEL','count':1,'flags':[]}],[self.d('B#1'),self.d('C#0')]);r=prepare(x,self.now)
  self.assertEqual(len(r['crosses']),1);self.assertIsNone(r['crosses'][0]['occurredAt'])
 def test_missing_decision_or_bad_hash_fails(self):
  x=self.inv([self.b('1')])
  with self.assertRaises(ValueError):prepare(x,self.now)
  x=self.inv([self.b('1')],decisions=[self.d('B#1')]);x['sources'][0]['sha256']='0'*64
  with self.assertRaises(ValueError):prepare(x,self.now)
 def test_first_hidden_later_visible_does_not_replace(self):
  x=self.inv([self.b('1','2027-01-01'),self.b('2')],decisions=[self.d('B#1','one',True,public=False,date='2027-01-01'),self.d('B#2','two',False)])
  r=prepare(x,self.now);self.assertEqual(r['crosses'][0]['date'],'2027-01-01');self.assertFalse(r['crosses'][0]['publicHitApproved'])
 def test_no_exact_time_inferred_from_rounded_register(self):
  x=self.inv([self.b('1')],decisions=[self.d('B#1')]);self.assertIsNone(prepare(x,self.now)['crosses'][0]['occurredAt'])
 def test_unproved_membership_or_wrong_first_fails(self):
  d=self.d('B#1');d['ownerObserved']=False
  with self.assertRaises(ValueError):prepare(self.inv([self.b('1')],decisions=[d]),self.now)
  d=self.d('B#1');d['observerInside']=False
  with self.assertRaises(ValueError):prepare(self.inv([self.b('1')],decisions=[d]),self.now)
  x=self.inv([self.b('1','2027-01-01'),self.b('2')],decisions=[self.d('B#1','one',False,date='2027-01-01'),self.d('B#2','two',True)])
  with self.assertRaises(ValueError):prepare(x,self.now)
if __name__=='__main__':unittest.main(verbosity=2)
