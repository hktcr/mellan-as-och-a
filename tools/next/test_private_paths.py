"""Synthetic paths only, no project data or repository mutations."""
import concurrent.futures,contextlib,json,os,pathlib,stat,sys,tempfile,unittest
from unittest.mock import patch,Mock
from history_import import private_path,ROOT
import history_refresh as refresh
from history_refresh import exclusive_private_copy,exclusive_private_receipt,_remove_owned

class PrivatePathTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.temp.name).resolve()
    def tearDown(self):self.temp.cleanup()
    def target(self,name):return self.root/name/'candidate.sqlite'
    def assertBlocked(self,p):
        with self.assertRaises((ValueError,PermissionError)):private_path(p)
    def test_safe_external_private_target(self):
        p=self.target('private');self.assertEqual(private_path(p),p)
        self.assertTrue(p.parent.is_dir());self.assertFalse(p.exists())
    def test_current_repository_rejected_before_creation(self):
        p=ROOT/'tools'/'test-never-create-private'/'candidate.sqlite'
        self.assertBlocked(p);self.assertFalse(p.parent.exists())
    def test_external_git_directory_marker(self):
        q=self.root/'external-repo';q.mkdir();(q/'.git').mkdir()
        p=q/'not-yet-created'/'candidate.sqlite';self.assertBlocked(p)
        self.assertFalse(p.parent.exists())
    def test_any_nested_ancestor_in_external_repo(self):
        q=self.root/'outer';q.mkdir();(q/'.git').mkdir()
        p=q/'deep'/'deep2'/'candidate.sqlite';self.assertBlocked(p)
        self.assertFalse(p.parent.exists())
    def test_worktree_git_file(self):
        q=self.root/'worktree';q.mkdir();(q/'.git').write_text('gitdir: ../metadata/worktrees/wt\n')
        p=q/'new'/'candidate.sqlite';self.assertBlocked(p);self.assertFalse(p.parent.exists())
    def test_bare_repository(self):
        q=self.root/'external.git';q.mkdir();(q/'HEAD').write_text('ref: refs/heads/main\n');(q/'objects').mkdir();(q/'refs').mkdir()
        self.assertBlocked(q/'uncreated'/'candidate.sqlite');self.assertFalse((q/'uncreated').exists())
    def test_broken_git_marker_also_rejected(self):
        q=self.root/'repo';q.mkdir();(q/'.git').symlink_to(q/'missing-metadata')
        self.assertBlocked(q/'candidate.sqlite')
    def test_alias_outside_to_repo_and_repo_to_outside(self):
        repo=self.root/'repo';repo.mkdir();(repo/'.git').mkdir()
        private=self.root/'private';private.mkdir()
        (self.root/'alias-in').symlink_to(repo,target_is_directory=True)
        (repo/'alias-out').symlink_to(private,target_is_directory=True)
        self.assertBlocked(self.root/'alias-in'/'nested'/'candidate.sqlite')
        self.assertBlocked(repo/'alias-out'/'nested'/'candidate.sqlite')
        self.assertFalse((repo/'nested').exists());self.assertFalse((private/'nested').exists())
    def test_private_directory_alias_resolves_checked_path(self):
        p=self.root/'private';p.mkdir();a=self.root/'alias';a.symlink_to(p,target_is_directory=True)
        self.assertEqual(private_path(a/'candidate.sqlite'),p/'candidate.sqlite')
    def test_final_symlink_rejected_even_private_to_private(self):
        q=self.root/'actual.sqlite';q.write_text('synthetic')
        p=self.root/'alias.sqlite';p.symlink_to(q);self.assertBlocked(p);self.assertEqual(q.read_text(),'synthetic')
    def test_docs_and_git_metadata_casefold(self):
        for name in ('docs','Docs','.git','.GIT'):
            self.assertBlocked(self.root/name/'candidate.sqlite')
            self.assertFalse((self.root/name).exists())
    def test_recheck_after_creation_detects_new_repo_marker(self):
        q=self.root/'becomes-repo';p=q/'candidate.sqlite'
        real=pathlib.Path.mkdir
        def changed(path,*a,**kw):
            real(path,*a,**kw)
            if path==q:real(q/'.git')
        with patch.object(pathlib.Path,'mkdir',changed):
            self.assertBlocked(p)
        self.assertFalse(p.exists())
    def test_parallel_same_canonical_target_exclusive(self):
        base=self.root/'base.sqlite';base.write_bytes(b'synthetic-only')
        private=self.root/'safe';private.mkdir();alias=self.root/'alias';alias.symlink_to(private,target_is_directory=True)
        dest=private/'copy.sqlite'
        def run(p):
            try:return exclusive_private_copy(base,p)
            except FileExistsError:return None
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:r=list(ex.map(run,[dest,alias/'copy.sqlite']))
        self.assertEqual(sum(v is not None for v in r),1)
        self.assertEqual(dest.read_bytes(),base.read_bytes());self.assertEqual(base.read_bytes(),b'synthetic-only')
        with self.assertRaises(ValueError):exclusive_private_copy(base,base)
    def test_failed_run_cannot_remove_different_target_identity(self):
        q=self.root/'some.sqlite';q.write_bytes(b'other-run')
        _remove_owned(q,(-1,-1));self.assertEqual(q.read_bytes(),b'other-run')
    def test_parallel_targets_safe_and_forbidden_are_independent(self):
        repo=self.root/'parallel-repo';repo.mkdir();(repo/'.git').write_text('gitdir: elsewhere')
        good=[self.root/('good-'+str(i))/'candidate.sqlite' for i in range(6)]
        bad=[repo/('bad-'+str(i))/'candidate.sqlite' for i in range(6)]
        def run(p):
            try:return private_path(p)
            except ValueError:return None
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
            result=list(ex.map(run,good+bad))
        self.assertEqual(result[:6],good);self.assertEqual(result[6:],[None]*6)
        self.assertTrue(all(p.parent.is_dir() for p in good));self.assertTrue(all(not p.parent.exists() for p in bad))
    def test_receipt_private_from_first_write_with_permissive_umask(self):
        p=self.root/'receipt.json';doc={'synthetic':'test'}
        real_dump=json.dump
        def observed_dump(value,stream,**kwargs):
            self.assertEqual(stat.S_IMODE(os.fstat(stream.fileno()).st_mode),0o600)
            self.assertEqual(stat.S_IMODE(p.stat().st_mode),0o600)
            return real_dump(value,stream,**kwargs)
        real_open=os.open
        def observed_open(path,flags,mode=0o777,*a,**kw):
            fd=real_open(path,flags,mode,*a,**kw)
            if path==p:self.assertEqual(stat.S_IMODE(os.fstat(fd).st_mode),0o600)
            return fd
        old=os.umask(0)
        try:
            with patch.object(refresh.os,'open',side_effect=observed_open),patch.object(refresh.json,'dump',side_effect=observed_dump):
                exclusive_private_receipt(p,doc)
        finally:os.umask(old)
        self.assertEqual(json.loads(p.read_text()),doc)
        self.assertEqual(stat.S_IMODE(p.stat().st_mode),0o600)
    def test_receipt_restrictive_umask_exact_mode(self):
        p=self.root/'receipt.json';old=os.umask(0o777)
        try:exclusive_private_receipt(p,{'synthetic':True})
        finally:os.umask(old)
        self.assertEqual(stat.S_IMODE(p.stat().st_mode),0o600)
    def test_receipt_partial_write_removed(self):
        p=self.root/'receipt.json'
        def partial(doc,f,**kw):
            f.write('{"partial":');f.flush();raise OSError('injected write failure')
        with patch.object(refresh.json,'dump',side_effect=partial),self.assertRaises(OSError):
            exclusive_private_receipt(p,{})
        self.assertFalse(p.exists())
    def test_receipt_fchmod_failure_removed_before_write(self):
        p=self.root/'receipt.json'
        with patch.object(refresh.os,'fchmod',side_effect=PermissionError('injected mode failure')),patch.object(refresh.json,'dump') as dump,self.assertRaises(PermissionError):
            exclusive_private_receipt(p,{})
        dump.assert_not_called();self.assertFalse(p.exists())
    def test_receipt_fsync_failure_removed(self):
        p=self.root/'receipt.json'
        with patch.object(refresh.os,'fsync',side_effect=OSError('injected sync failure')),self.assertRaises(OSError):
            exclusive_private_receipt(p,{})
        self.assertFalse(p.exists())
    def test_receipt_existing_and_symlink_preserved(self):
        p=self.root/'existing';p.write_text('other')
        with self.assertRaises(FileExistsError):exclusive_private_receipt(p,{})
        alias=self.root/'receipt.json';alias.symlink_to(p)
        with self.assertRaises(ValueError):exclusive_private_receipt(alias,{})
        self.assertEqual(p.read_text(),'other');self.assertTrue(alias.is_symlink())
    def test_receipt_symlink_inserted_after_validation(self):
        p=self.root/'receipt.json';other=self.root/'other';other.write_text('untouched')
        real_open=os.open
        def inserted(path,flags,mode=0o777,*a,**kw):
            if path==p:p.symlink_to(other)
            return real_open(path,flags,mode,*a,**kw)
        with patch.object(refresh.os,'open',side_effect=inserted),self.assertRaises(OSError):
            exclusive_private_receipt(p,{})
        self.assertEqual(other.read_text(),'untouched');self.assertTrue(p.is_symlink())
    def test_receipt_replacement_inode_not_removed_on_failure(self):
        p=self.root/'receipt.json'
        def replace(doc,f,**kwargs):
            f.write('partial');f.flush();p.unlink();p.write_text('other-run')
            raise OSError('injected failure after replacement')
        with patch.object(refresh.json,'dump',side_effect=replace),self.assertRaises(OSError):
            exclusive_private_receipt(p,{})
        self.assertEqual(p.read_text(),'other-run')
    def test_receipt_parallel_same_canonical_target(self):
        q=self.root/'safe';q.mkdir();alias=self.root/'alias';alias.symlink_to(q,target_is_directory=True)
        p=q/'receipt.json'
        def run(item):
            dest,i=item
            try:exclusive_private_receipt(dest,{'winner':i});return i
            except FileExistsError:return None
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
            results=list(ex.map(run,[(p,1),(alias/'receipt.json',2)]))
        winners=[i for i in results if i is not None];self.assertEqual(len(winners),1)
        self.assertEqual(json.loads(p.read_text()),{'winner':winners[0]})
    def _run_refresh_main(self,base,dest,receipt):
        argv=['history_refresh.py','--base',str(base),'--expected-base-sha256',refresh.private_sha(base),'--candidate',str(dest),'--receipt',str(receipt),'--year','2026']
        db=Mock()
        with patch.object(sys,'argv',argv),patch.object(refresh,'connect',return_value=db),patch.object(refresh,'Region'),patch.object(refresh,'year_plan',return_value={}),patch.object(refresh,'apply_plan',return_value={'synthetic':True}):
            try:refresh.main()
            finally:db.close.assert_called_once()
    def test_main_receipt_failure_removes_own_candidate_and_receipt(self):
        base=self.root/'base.sqlite';base.write_bytes(b'synthetic')
        dest=self.root/'candidate.sqlite';receipt=self.root/'receipt.json'
        def partial(doc,f,**kw):
            f.write('partial');f.flush();raise OSError('injected write failure')
        with patch.object(refresh.json,'dump',side_effect=partial),self.assertRaises(OSError):
            self._run_refresh_main(base,dest,receipt)
        self.assertFalse(dest.exists());self.assertFalse(receipt.exists());self.assertEqual(base.read_bytes(),b'synthetic')
    def test_main_receipt_mode_failure_removes_own_candidate_and_receipt(self):
        base=self.root/'base.sqlite';base.write_bytes(b'synthetic')
        dest=self.root/'candidate.sqlite';receipt=self.root/'receipt.json'
        with patch.object(refresh.os,'fchmod',side_effect=PermissionError('mode failure')),self.assertRaises(PermissionError):
            self._run_refresh_main(base,dest,receipt)
        self.assertFalse(dest.exists());self.assertFalse(receipt.exists());self.assertEqual(base.read_bytes(),b'synthetic')
    def test_main_receipt_interruption_removes_own_candidate_and_receipt(self):
        base=self.root/'base.sqlite';base.write_bytes(b'synthetic')
        dest=self.root/'candidate.sqlite';receipt=self.root/'receipt.json'
        def interrupted(doc,f,**kw):
            f.write('partial');f.flush();raise KeyboardInterrupt()
        with patch.object(refresh.json,'dump',side_effect=interrupted),self.assertRaises(KeyboardInterrupt):
            self._run_refresh_main(base,dest,receipt)
        self.assertFalse(dest.exists());self.assertFalse(receipt.exists());self.assertEqual(base.read_bytes(),b'synthetic')
    def test_main_competing_receipt_preserves_winner_and_removes_own_candidate(self):
        base=self.root/'base.sqlite';base.write_bytes(b'synthetic')
        dest=self.root/'candidate.sqlite';receipt=self.root/'receipt.json'
        original=refresh.exclusive_private_receipt
        def competing(path,doc):
            original(path,{'other':'winner'})
            original(path,doc)
        with patch.object(refresh,'exclusive_private_receipt',side_effect=competing),self.assertRaises(FileExistsError):
            self._run_refresh_main(base,dest,receipt)
        self.assertFalse(dest.exists()); self.assertEqual(json.loads(receipt.read_text()),{'other':'winner'})
        self.assertEqual(base.read_bytes(),b'synthetic')
    def test_main_success_pairs_digest_and_private_receipt(self):
        base=self.root/'base.sqlite';base.write_bytes(b'synthetic')
        dest=self.root/'candidate.sqlite';receipt=self.root/'receipt.json'
        self._run_refresh_main(base,dest,receipt)
        self.assertEqual(json.loads(receipt.read_text())['candidateSHA256'],refresh.private_sha(dest))
        self.assertEqual(stat.S_IMODE(receipt.stat().st_mode),0o600)
if __name__=='__main__':unittest.main(verbosity=2)
