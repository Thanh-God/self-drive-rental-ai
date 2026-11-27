"""Guard tests for run-suite.py (TS1-F0). Run: python -X utf8 scripts/coordination/c14-core/test_suite.py"""
import importlib.util, json, tempfile, unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('run_suite', HERE / 'run-suite.py')
rs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rs)
SUITES = rs.load_mysql_runner().SUITES


def manifest(*steps):
    return {'version': 1, 'profiles': {'p': {'steps': list(steps)}}}


def xml(path, name, tests=2, failures=0, errors=0, skipped=0, skipped_case=None):
    case = f'<testcase classname="com.carrental.{name}" name="{skipped_case}"><skipped/></testcase>' if skipped_case else ''
    Path(path, f'TEST-com.carrental.{name}.xml').write_text(
        f'<testsuite name="com.carrental.{name}" tests="{tests}" failures="{failures}" errors="{errors}" skipped="{skipped}">{case}</testsuite>')


class ManifestTest(unittest.TestCase):
    def test_shipped_manifest_profiles_are_valid(self):
        data = json.loads(rs.MANIFEST.read_text(encoding='utf-8'))
        for name in data['profiles']:
            self.assertTrue(rs.validate_manifest(data, name, SUITES))

    def test_refuses_unknown_profile_kind_suite_flag_and_outside_script(self):
        bad = [
            (manifest({'id': 'a', 'kind': 'shell'}), 'kind'),
            (manifest({'id': 'a', 'kind': 'native', 'suites': ['NotARegisteredSuite']}), 'registered'),
            (manifest({'id': 'n', 'kind': 'native', 'suites': [SUITES[0]]}, {'id': 'b', 'kind': 'browser', 'script': 'scripts/operations/verify-email-otp.cjs', 'flags': ['--anything'], 'needs': 'n'}), 'flag'),
            (manifest({'id': 'n', 'kind': 'native', 'suites': [SUITES[0]]}, {'id': 'b', 'kind': 'browser', 'script': 'frontend/package.json', 'needs': 'n'}), 'repository script'),
            (manifest({'id': 'b', 'kind': 'browser', 'script': 'scripts/operations/verify-email-otp.cjs', 'needs': 'n'}), 'earlier native'),
            (manifest({'id': 'a', 'kind': 'frontend', 'commands': ['deploy']}), 'frontend'),
            (manifest({'id': 'a', 'kind': 'maven-test', 'tests': ['X; rm -rf']}), 'class names'),
            (manifest({'id': 'a', 'kind': 'maven-test', 'tests': ['A']}, {'id': 'a', 'kind': 'maven-test', 'tests': ['B']}), 'unique'),
        ]
        for data, words in bad:
            with self.assertRaises(AssertionError, msg=words) as e:
                rs.validate_manifest(data, 'p', SUITES)
            self.assertIn(words.split()[0].lower(), str(e.exception).lower())
        with self.assertRaises(AssertionError):
            rs.validate_manifest(manifest({'id': 'a', 'kind': 'maven-test', 'tests': ['A']}), 'other', SUITES)


class JudgeTest(unittest.TestCase):
    def counts(self, **kw):
        base = {'tests': 3, 'failures': 0, 'errors': 0, 'skipped': 0, 'skippedMethods': [], 'reports': 1}
        base.update(kw)
        return base

    def test_maven_pass_needs_a_clean_nonempty_report(self):
        step = {'id': 'a', 'kind': 'maven-test', 'tests': ['A']}
        self.assertEqual(rs.judge(step, 0, self.counts())[0], 'PASS')
        self.assertEqual(rs.judge(step, 1, self.counts())[0], 'FAIL')
        self.assertEqual(rs.judge(step, 0, self.counts(reports=0, tests=0))[0], 'FAIL')
        self.assertEqual(rs.judge(step, 0, None)[0], 'FAIL')
        self.assertEqual(rs.judge(step, 0, self.counts(errors=1))[0], 'FAIL')
        self.assertEqual(rs.judge(step, None)[0], 'NOT RUN')

    def test_skips_need_explicit_approval_by_method(self):
        skipped = self.counts(skipped=1, skippedMethods=['com.carrental.A#live'])
        self.assertEqual(rs.judge({'kind': 'maven-test'}, 0, skipped)[0], 'FAIL')
        self.assertEqual(rs.judge({'kind': 'maven-test', 'allowSkipped': ['com.carrental.A#live']}, 0, skipped)[0], 'PASS')
        self.assertEqual(rs.judge({'kind': 'maven-test', 'allowSkipped': ['com.carrental.A#other']}, 0, skipped)[0], 'FAIL')

    def test_browser_needs_assertions_and_cleanup(self):
        step = {'kind': 'browser'}
        self.assertEqual(rs.judge(step, 0, artifacts={'assertions': [{'name': 'x'}], 'cleanup': {'fixtureStopped': True}})[0], 'PASS')
        self.assertEqual(rs.judge(step, 0, artifacts={'assertions': [], 'cleanup': {'fixtureStopped': True}})[0], 'FAIL')
        self.assertEqual(rs.judge(step, 0, artifacts={'assertions': [{'name': 'x'}]})[0], 'FAIL')
        self.assertEqual(rs.judge(step, 0, artifacts=None)[0], 'FAIL')


class SummaryTest(unittest.TestCase):
    steps = [{'id': 'a', 'kind': 'maven-test'}, {'id': 'b', 'kind': 'native'}, {'id': 'c', 'kind': 'browser'}]

    def test_all_pass(self):
        s = rs.summarize('p', self.steps, {k: {'status': 'PASS'} for k in 'abc'})
        self.assertEqual((s['status'], s['executed'], s['missing']), ('PASS', 3, []))

    def test_a_step_that_never_ran_or_was_blocked_fails_the_profile(self):
        s = rs.summarize('p', self.steps, {'a': {'status': 'PASS'}, 'b': {'status': 'PASS'}})
        self.assertEqual((s['status'], s['executed'], s['missing']), ('FAIL', 2, ['c']))
        s = rs.summarize('p', self.steps, {'a': {'status': 'PASS'}, 'b': {'status': 'FAIL'}, 'c': {'status': 'BLOCKED'}})
        self.assertEqual((s['status'], s['missing']), ('FAIL', ['c']))

    def test_summary_files_written(self):
        with tempfile.TemporaryDirectory() as d:
            rs.write_summary(Path(d), rs.summarize('p', self.steps, {'a': {'status': 'PASS', 'counts': {'tests': 2, 'failures': 0, 'errors': 0, 'skipped': 0}}}))
            self.assertEqual(json.loads(Path(d, 'SUMMARY.json').read_text(encoding='utf-8'))['missing'], ['b', 'c'])
            self.assertIn('| a | maven-test | PASS |', Path(d, 'SUMMARY.md').read_text(encoding='utf-8'))


class SurefireTest(unittest.TestCase):
    def test_counts_only_requested_classes_and_lists_skipped_methods(self):
        with tempfile.TemporaryDirectory() as d:
            xml(d, 'EmailVerificationHttpTest', tests=5, skipped=1, skipped_case='mysqlOnly')
            xml(d, 'OtherTest', tests=7, failures=2)
            c = rs.surefire_counts(d, ['EmailVerificationHttpTest'])
            self.assertEqual((c['reports'], c['tests'], c['failures'], c['skipped']), (1, 5, 0, 1))
            self.assertEqual(c['skippedMethods'], ['com.carrental.EmailVerificationHttpTest#mysqlOnly'])
            self.assertEqual(rs.surefire_counts(d)['tests'], 12)
            self.assertEqual(rs.surefire_counts(Path(d, 'missing'))['reports'], 0)


class PreflightTest(unittest.TestCase):
    def test_evidence_must_be_new_and_inside_runtime(self):
        h2 = [{'id': 'a', 'kind': 'maven-test', 'tests': ['A']}]
        with self.assertRaises(AssertionError):
            rs.preflight(rs.REPO / 'docs' / 'x', h2, None)
        with self.assertRaises(AssertionError):
            rs.preflight(rs.REPO / '.runtime', h2, None)

    def test_native_steps_need_historical_migrations_under_runtime(self):
        native = [{'id': 'n', 'kind': 'native', 'suites': [SUITES[0]]}]
        with self.assertRaises(AssertionError) as e:
            rs.preflight(rs.REPO / '.runtime' / 'ts1-preflight-never-created', native, None)
        self.assertIn('historical', str(e.exception))
        with self.assertRaises(AssertionError):
            rs.preflight(rs.REPO / '.runtime' / 'ts1-preflight-never-created', native, rs.REPO / 'docs')

    def test_dry_run_executes_nothing(self):
        with mock.patch.object(rs.subprocess, 'run') as run, mock.patch('builtins.print'):
            self.assertEqual(rs.main(['--profile', 'f0-smoke', '--evidence', '.runtime/never-created', '--dry-run']), 0)
        run.assert_not_called()
        self.assertFalse((rs.REPO / '.runtime/never-created').exists())

    def test_maven_wrapper_is_called_by_absolute_path(self):
        # F0 regression: 'cmd /c mvnw.cmd' was not found from the working directory.
        with tempfile.TemporaryDirectory() as d, mock.patch.object(rs, 'call', return_value=(1, 0.1)) as call:
            rs.run_step({'id': 'h', 'kind': 'maven-test', 'tests': ['EmailVerificationHttpTest']}, Path(d), {})
        wrapper = Path(call.call_args[0][0][2])
        self.assertTrue(wrapper.is_absolute() and wrapper.name == 'mvnw.cmd' and wrapper.is_file())

    def test_child_env_drops_database_and_mail_secrets(self):
        with mock.patch.dict(rs.os.environ, {k: 'x' for k in rs.SCRUB}):
            env = rs.child_env()
        self.assertFalse(set(rs.SCRUB) & set(env))
        self.assertEqual(env['JAVA_HOME'], str(rs.JAVA_HOME))


if __name__ == '__main__':
    unittest.main(verbosity=1)
