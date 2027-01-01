"""Only synthetic lists, no network or private files."""
import unittest, json
from year_card import result
from test_next import t,cross_doc,cross, FINDS
class YearCardTests(unittest.TestCase):
    def setUp(self):self.n=t('2027-01-01T10:05:00Z');self.finds=json.loads(FINDS)
    def test_unverified_never_zero(self):
        s=result(None,self.n,self.finds);self.assertEqual(s['status'],'unverified');self.assertIsNone(s['verifiedAt']);self.assertEqual(s['species'],[])
    def test_verified_empty_is_explicit(self):
        s=result(cross_doc(self.n),self.n,self.finds);self.assertEqual(s['status'],'verified');self.assertEqual(s['species'],[]);self.assertEqual(s['verifiedAt'],'2027-01-01T10:00:00Z')
    def test_verified_nonempty_minimal_public_fields(self):
        r=cross('900001','TESTFÅGEL','2027-01-01','2027-01-01T09:00:00Z','2027-01-01T09:30:00Z')
        s=result(cross_doc(self.n,[r]),self.n,self.finds);self.assertEqual(s['species'],[{'taxonId':'900001','name':'TESTFÅGEL'}])
        r['publicCrossApproved']=False;r['publicHitApproved']=False;s=result(cross_doc(self.n,[r]),self.n,self.finds);self.assertEqual(s['status'],'unverified')
    def test_mismatch_and_stale_rejected(self):
        with self.assertRaises(ValueError):result(cross_doc(t('2027-01-01T01:00:00Z')),self.n,self.finds)
        f={**self.finds,'status':'ready','finds':[{'taxonId':'900001','name':'TESTFÅGEL','date':'2027-01-01','verified':True,'visibility':'public','yearFirst':True}]}
        with self.assertRaises(ValueError):result(cross_doc(self.n),self.n,f)
if __name__=='__main__':unittest.main(verbosity=2)
