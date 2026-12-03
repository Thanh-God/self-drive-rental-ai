"""Guard tests for run-suite.py (TS1-F0). Run: python -X utf8 scripts/coordination/c14-core/test_suite.py"""
import importlib.util, json, re, sys, tempfile, time, unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('run_suite', HERE / 'run-suite.py')
rs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rs)
SUITES = rs.load_mysql_runner().SUITES
# TS1-G F-G09: unit tests never read the local pool registry, so guarded steps make no real Docker call; tests that
# need a fixture name give a temporary registry.
rs.MYSQL_REGISTRY = Path(tempfile.gettempdir()) / 'ts1-unit-no-registry-never-created.json'
assert not rs.MYSQL_REGISTRY.exists()


def manifest(*steps):
    return {'version': 1, 'profiles': {'p': {'steps': list(steps)}}}


def xml(path, name, tests=2, failures=0, errors=0, skipped=0, skipped_case=None):
    case = f'<testcase classname="com.carrental.{name}" name="{skipped_case}"><skipped/></testcase>' if skipped_case else ''
    Path(path, f'TEST-com.carrental.{name}.xml').write_text(
        f'<testsuite name="com.carrental.{name}" tests="{tests}" failures="{failures}" errors="{errors}" skipped="{skipped}">{case}</testsuite>')


class ManifestTest(unittest.TestCase):
    def test_rt_r0_incident_suites_are_registered_selected_and_valid(self):
        runner = rs.load_mysql_runner()
        requested = ['ViolationNoticeHttpTest', 'CompensationClaimHttpTest']
        for suite, count in zip(requested, [5, 7]):
            self.assertEqual(SUITES.count(suite), 1)
            self.assertIn(suite, runner.select_suites(None, {}))
            source = (rs.REPO / f'backend/src/test/java/com/carrental/{suite}.java').read_text(encoding='utf-8')
            self.assertEqual(len(re.findall(r'^\s*@Test\b', source, re.MULTILINE)), count)
        self.assertEqual(runner.select_suites(requested, {}), requested)
        self.assertTrue(rs.validate_manifest(manifest({'id': 'r0', 'kind': 'native', 'suites': requested}), 'p', SUITES))
        with self.assertRaisesRegex(AssertionError, 'registered'):
            rs.validate_manifest(manifest({'id': 'r0', 'kind': 'native', 'suites': requested + ['ViolationNoticeHttpTypo']}), 'p', SUITES)

    def test_rt_r0_migration_requires_all_17_current_methods(self):
        runner = rs.load_mysql_runner()
        backend = rs.REPO / 'backend'
        self.assertEqual(runner.declared_tests(backend, 'MySqlMigrationTest'), 17)
        runner.assert_migration_suite_complete(backend, [17, 0, 0, 0])
        for incomplete in (10, 16, 18):
            with self.assertRaisesRegex(AssertionError, 'of 17 declared tests'):
                runner.assert_migration_suite_complete(backend, [incomplete, 0, 0, 0])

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
        good = {'assertions': [{'name': 'x', 'actual': [1, 'a'], 'expected': [1, 'a']}],
                'cleanup': {'ownedProcessesStopped': True, 'fixtureStopped': True}}
        self.assertEqual(rs.judge(step, 0, artifacts=good)[0], 'PASS')
        self.assertEqual(rs.judge(step, 0, artifacts={**good, 'assertions': []})[0], 'FAIL')
        self.assertEqual(rs.judge(step, 0, artifacts={'assertions': good['assertions']})[0], 'FAIL')
        self.assertEqual(rs.judge(step, 0, artifacts=None)[0], 'FAIL')

    def test_browser_record_must_match_and_cleanup_must_be_complete(self):
        # TS1-G F-G06: a report with a failing or incomplete assertion record, or an unfinished cleanup, does not pass.
        step = {'kind': 'browser'}
        good = {'assertions': [{'name': 'x', 'actual': True, 'expected': True}],
                'cleanup': {'ownedProcessesStopped': True, 'fixtureStopped': True}}
        for bad in ({**good, 'assertions': [{'name': 'x', 'actual': False, 'expected': True}]},
                    {**good, 'assertions': [{'name': 'x', 'actual': True}]},
                    {**good, 'assertions': ['x']},
                    {**good, 'cleanup': {'ownedProcessesStopped': False, 'fixtureStopped': True}},
                    {**good, 'cleanup': {'ownedProcessesStopped': True}}):
            self.assertEqual(rs.judge(step, 0, artifacts=bad)[0], 'FAIL', bad)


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
        # TS1-F regression: the step clears the report folders, so the test points them at a temporary copy and never
        # touches backend/target (an earlier version deleted the reports of a Maven build running at the same time).
        with tempfile.TemporaryDirectory() as d, mock.patch.object(rs, 'call', return_value=(1, 0.1)) as call,              mock.patch.object(rs, 'REPORT_DIRS', [Path(d) / 'surefire-reports', Path(d) / 'failsafe-reports']),              mock.patch.object(rs.shutil, 'rmtree', wraps=rs.shutil.rmtree) as rmtree:
            (Path(d) / 'surefire-reports').mkdir()
            rs.run_step({'id': 'h', 'kind': 'maven-test', 'tests': ['EmailVerificationHttpTest']}, Path(d), {})
            self.assertTrue(all(Path(c[0][0]).is_relative_to(d) for c in rmtree.call_args_list))
        wrapper = Path(call.call_args[0][0][2])
        self.assertTrue(wrapper.is_absolute() and wrapper.name == 'mvnw.cmd' and wrapper.is_file())

    def test_verify_counts_failsafe_reports_too(self):
        with tempfile.TemporaryDirectory() as d:
            sure, safe = Path(d) / 'surefire-reports', Path(d) / 'failsafe-reports'
            sure.mkdir(); safe.mkdir(); (sure / 'stale.txt').write_text('old run')
            def build(*_args, **_kw):
                sure.mkdir(); safe.mkdir()  # the step cleared both folders before the build
                xml(sure, 'UnitTest', tests=3); xml(safe, 'LiveIT', tests=2, errors=1)
                return (0, 1.0)
            with mock.patch.object(rs, 'REPORT_DIRS', [sure, safe]), mock.patch.object(rs, 'call', side_effect=build):
                r = rs.run_step({'id': 'v', 'kind': 'maven-verify'}, Path(d), {})
        self.assertEqual((r['counts']['tests'], r['counts']['errors'], r['status']), (5, 1, 'FAIL'))

    def test_frontend_modes_are_pinned_and_recorded_whatever_the_shell_says(self):
        # TS1-G F-G01: a VITE_DATA_MODE left in the shell must not turn the API test/lint/build into demo.
        with tempfile.TemporaryDirectory() as d, mock.patch.dict(rs.os.environ, {'VITE_DATA_MODE': 'demo'}), \
             mock.patch.object(rs, 'call', return_value=(0, 0.1)) as call:
            r = rs.run_step({'id': 'f', 'kind': 'frontend', 'commands': ['test', 'lint', 'build', 'build-demo']}, Path(d), {})
            recorded = json.loads((Path(d) / 'f-modes.json').read_text(encoding='utf-8'))
        self.assertEqual([c[0][3]['VITE_DATA_MODE'] for c in call.call_args_list], ['api', 'api', 'api', 'demo'])
        self.assertEqual(recorded, {'test': 'api', 'lint': 'api', 'build': 'api', 'build-demo': 'demo'})
        self.assertEqual((r['status'], r['modes']), ('PASS', recorded))

    def test_timeout_kills_the_whole_process_tree(self):
        # TS1-G regression: a native step timed out and left Maven and the surefire JVM (grandchildren) running.
        # F-G10: the record is read back from the process table, not assumed.
        d = tempfile.mkdtemp()
        pid_file, grandchild = Path(d) / 'grandchild.pid', None
        child = ("import subprocess,sys,time; p=subprocess.Popen([sys.executable,'-c','import time; time.sleep(120)']);"
                 f"open(r'{pid_file}','w').write(str(p.pid)); time.sleep(120)")
        try:
            code, seconds = rs.call([sys.executable, '-c', child], d, Path(d) / 'x.log', dict(rs.os.environ), timeout=5)
            grandchild = int(pid_file.read_text())
            record = json.loads(rs.kill_record(Path(d) / 'x.log').read_text(encoding='utf-8'))
            self.assertEqual(code, 124)
            self.assertLess(seconds, 90)
            self.assertIn(grandchild, record['tree'])
            self.assertEqual((record['remaining'], record['killed']), ([], True))
            self.assertNotIn(grandchild, rs.process_table())
        finally:
            # F-G11: the test cleans up after itself even when taskkill or the process table is refused: TerminateProcess
            # the grandchild (its pid is read here, also when call() failed), then remove the folder without hiding errors.
            if grandchild is None and pid_file.is_file():
                grandchild = int(pid_file.read_text())
            if grandchild:
                rs.terminate(grandchild)
            for attempt in range(20):
                try:
                    rs.shutil.rmtree(d)
                    break
                except OSError:
                    if attempt == 19:
                        raise
                    time.sleep(0.5)

    def test_terminate_ends_a_real_process_without_taskkill(self):
        # F-G11: the fallback used when taskkill is refused works through TerminateProcess alone.
        p = rs.subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(120)'])
        try:
            self.assertTrue(rs.terminate(p.pid))
            self.assertIsNotNone(p.wait(timeout=10))
        finally:
            if p.poll() is None:
                p.kill(); p.wait(timeout=10)
        self.assertFalse(rs.terminate(p.pid + 4000003))  # no such process

    def test_a_tree_that_survives_or_cannot_be_listed_is_not_reported_killed(self):
        proc = mock.Mock(pid=10)
        failed = mock.Mock(returncode=1, stderr='Access is denied.')
        # Grandchild 12 survives taskkill and the single retry.
        with mock.patch.object(rs, 'process_table', side_effect=[{10: 1, 11: 10, 12: 11}, {12: 11}, {12: 11}]), \
             mock.patch.object(rs.subprocess, 'run', return_value=failed), mock.patch.object(rs, 'terminate', return_value=False) as terminate:
            r = rs.kill_tree(proc)
        self.assertEqual((r['taskkillExit'], r['tree'], r['remaining'], r['killed']), (1, [10, 11, 12], [12], False))
        terminate.assert_called_once_with(12)  # F-G11: a refused taskkill falls back to TerminateProcess
        self.assertIn('denied', r['taskkillStderr'])
        # The process table cannot be read: unknown, never killed.
        with mock.patch.object(rs, 'process_table', return_value=None), mock.patch.object(rs.subprocess, 'run', return_value=failed), \
             mock.patch.object(rs, 'terminate') as terminate:
            r = rs.kill_tree(proc)
        terminate.assert_not_called()
        self.assertEqual((r['tree'], r['remaining'], r['killed']), (None, None, False))
        # A child re-parented away is still found from the list taken before the kill, then killed one by one.
        with mock.patch.object(rs, 'process_table', side_effect=[{10: 1, 11: 10}, {11: 999}, {}]), \
             mock.patch.object(rs.subprocess, 'run', return_value=mock.Mock(returncode=0, stderr='')) as run:
            r = rs.kill_tree(proc)
        self.assertEqual((r['remaining'], r['killed']), ([], True))
        self.assertIn(['taskkill', '/F', '/PID', '11'], [c[0][0] for c in run.call_args_list])

    def test_timeout_stops_the_fixture_only_when_the_step_started_it(self):
        step = {'id': 'n', 'kind': 'native', 'timeoutSeconds': 60}
        for before, killed, expect_stop in ((False, True, True), (True, False, False)):
            states = iter([before, True, False])
            with tempfile.TemporaryDirectory() as d:
                registry, log = Path(d) / 'mysql-core.json', Path(d) / 'n.log'
                registry.write_text(json.dumps({'name': 'kltn-c14-core-test'}), encoding='utf-8')
                rs.kill_record(log).write_text(json.dumps({'killed': killed, 'remaining': [] if killed else [5]}), encoding='utf-8')
                with mock.patch.object(rs, 'MYSQL_REGISTRY', registry), mock.patch.object(rs, 'fixture_running', side_effect=lambda _: next(states)), \
                     mock.patch.object(rs.subprocess, 'run') as run:
                    code, _ = rs.guarded(step, Path(d), log, lambda: (124, 60.0))
                record = json.loads((Path(d) / 'n-timeout-cleanup.json').read_text(encoding='utf-8'))
            self.assertEqual(code, 124)
            self.assertEqual([c[0][0] for c in run.call_args_list if c[0][0][:2] == ['docker', 'stop']],
                             [['docker', 'stop', 'kltn-c14-core-test']] if expect_stop else [], before)
            self.assertEqual((record['runningBefore'], record['processTreeKilled'], record['timeoutSeconds']), (before, killed, 60))
        # No registry: nothing is inspected or stopped; no kill record: the tree is not reported killed.
        with tempfile.TemporaryDirectory() as d, mock.patch.object(rs.subprocess, 'run') as run:
            rs.guarded(step, Path(d), Path(d) / 'n.log', lambda: (124, 60.0))
            record = json.loads((Path(d) / 'n-timeout-cleanup.json').read_text(encoding='utf-8'))
            run.assert_not_called()
        self.assertEqual((record['fixture'], record['processTreeKilled']), (None, False))
        with tempfile.TemporaryDirectory() as d, mock.patch.object(rs, 'fixture_running') as running, mock.patch.object(rs.subprocess, 'run') as run:
            self.assertEqual(rs.guarded(step, Path(d), Path(d) / 'n.log', lambda: (1, 5.0)), (1, 5.0))
            self.assertFalse((Path(d) / 'n-timeout-cleanup.json').exists())
            run.assert_not_called(); running.assert_not_called()

    def test_step_timeout_is_declared_and_bounded(self):
        base = {'id': 'n', 'kind': 'native', 'suites': [SUITES[0]]}
        rs.validate_manifest(manifest({**base, 'timeoutSeconds': 7200}), 'p', SUITES, [])
        for bad in (10, 99999, '7200'):
            with self.assertRaisesRegex(AssertionError, 'timeoutSeconds'):
                rs.validate_manifest(manifest({**base, 'timeoutSeconds': bad}), 'p', SUITES, [])
        core = json.loads((rs.HERE / 'suite-manifest.json').read_text(encoding='utf-8'))['profiles']['core']['steps']
        self.assertEqual(next(s for s in core if s['id'] == 'native-core')['timeoutSeconds'], 7200)

    def test_child_env_drops_database_and_mail_secrets(self):
        with mock.patch.dict(rs.os.environ, {k: 'x' for k in rs.SCRUB}):
            env = rs.child_env()
        self.assertFalse(set(rs.SCRUB) & set(env))
        self.assertEqual(env['JAVA_HOME'], str(rs.JAVA_HOME))


LIVE_SUITES = rs.load_mysql_runner().LIVE_QWEN_SUITES


class LiveTest(unittest.TestCase):
    """TS1-F: live steps are explicit, gated by --live and never start a service."""

    def test_live_declarations_must_match_what_the_step_runs(self):
        live_native = {'id': 'n', 'kind': 'native', 'suites': [LIVE_SUITES[0]]}
        with self.assertRaisesRegex(AssertionError, 'live: qwen'):
            rs.validate_manifest(manifest(live_native), 'p', SUITES, LIVE_SUITES)
        rs.validate_manifest(manifest({**live_native, 'live': 'qwen'}), 'p', SUITES, LIVE_SUITES)
        with self.assertRaisesRegex(AssertionError, 'live: qwen'):
            rs.validate_manifest(manifest({'id': 'n', 'kind': 'native', 'suites': [SUITES[0]], 'live': 'qwen'}), 'p', SUITES, LIVE_SUITES)
        base = {'id': 'n', 'kind': 'native', 'suites': [SUITES[0]]}
        chat = {'id': 'b', 'kind': 'browser', 'script': 'scripts/operations/verify-ai-chat.cjs', 'flags': ['--ai-chat'], 'needs': 'n'}
        with self.assertRaisesRegex(AssertionError, 'live: qwen'):
            rs.validate_manifest(manifest(base, chat), 'p', SUITES, LIVE_SUITES)
        rs.validate_manifest(manifest(base, {**chat, 'live': 'qwen'}), 'p', SUITES, LIVE_SUITES)
        with self.assertRaisesRegex(AssertionError, 'Unknown live'):
            rs.validate_manifest(manifest({**base, 'live': 'gemini'}), 'p', SUITES, LIVE_SUITES)
        # The itinerary proof needs the OSRM that only the routing runner starts.
        with self.assertRaisesRegex(AssertionError, 'flag'):
            rs.validate_manifest(manifest(base, {'id': 'b', 'kind': 'browser', 'script': 'scripts/operations/verify-itinerary.cjs', 'flags': ['--itinerary'], 'needs': 'n'}), 'p', SUITES, LIVE_SUITES)
        routing = {'id': 'r', 'kind': 'routing', 'needs': 'n'}
        with self.assertRaisesRegex(AssertionError, 'live: routing'):
            rs.validate_manifest(manifest(base, routing), 'p', SUITES, LIVE_SUITES)
        for scope in (None, 'all', 'no-qwen'):
            rs.validate_manifest(manifest(base, {**routing, 'live': 'routing', 'itineraryScope': scope, 'script': 'scripts/operations/verify-itinerary.cjs'}), 'p', SUITES, LIVE_SUITES)
        with self.assertRaisesRegex(AssertionError, 'Unknown itinerary scope'):
            rs.validate_manifest(manifest(base, {**routing, 'live': 'routing', 'itineraryScope': 'qwen'}), 'p', SUITES, LIVE_SUITES)
        with self.assertRaisesRegex(AssertionError, 'Only routing'):
            rs.validate_manifest(manifest({**base, 'live': 'routing'}), 'p', SUITES, LIVE_SUITES)

    def test_every_allowed_skip_runs_natively_or_has_a_reason(self):
        # TS1 F-G05 option B: no allowed skip is silently left without a MySQL run or a written reason.
        native = {'id': 'n', 'kind': 'native', 'suites': ['RouteVersionGuardTest']}
        route = 'com.carrental.RouteVersionGuardTest#concurrentRouteUpdatesOnlyOneRequestWins'
        probe = 'com.carrental.CancelBoundaryFlywayHistoryTest#appliedFlywayChecksumsMatchTheFinalMigrationResources'
        verify = {'id': 'v', 'kind': 'maven-verify', 'allowSkipped': [route, probe], 'notRunInProfile': {probe: 'test-suite guard'}}
        rs.validate_manifest(manifest(verify, native), 'p', SUITES, [])
        for bad, message in (({**verify, 'notRunInProfile': {}}, 'no notRunInProfile reason'),
                             ({**verify, 'notRunInProfile': {probe: 'x', route: 'y'}}, 'runs natively here'),
                             ({**verify, 'notRunInProfile': {probe: ' '}}, 'reason'),
                             ({**verify, 'notRunInProfile': {probe: 'x', 'com.carrental.Other#m': 'y'}}, 'only allowed skips')):
            with self.assertRaisesRegex(AssertionError, message):
                rs.validate_manifest(manifest(bad, native), 'p', SUITES, [])
        with self.assertRaisesRegex(AssertionError, 'no notRunInProfile reason'):
            rs.validate_manifest(manifest(verify), 'p', SUITES, [])  # without the native step the route race is uncovered

    def test_core_runs_the_route_race_on_mysql_and_explains_the_rest(self):
        core = json.loads((rs.HERE / 'suite-manifest.json').read_text(encoding='utf-8'))['profiles']['core']['steps']
        self.assertIn('RouteVersionGuardTest', rs.load_mysql_runner().SUITES)
        self.assertIn('RouteVersionGuardTest', next(s for s in core if s['id'] == 'native-core')['suites'])
        reasons = next(s for s in core if s['id'] == 'verify')['notRunInProfile']
        self.assertEqual(len(reasons), 9)
        self.assertNotIn('com.carrental.RouteVersionGuardTest#concurrentRouteUpdatesOnlyOneRequestWins', reasons)

    def test_routing_suites_are_refused_in_native_steps_and_match_run_mysql(self):
        # TS1-G regression: core listed LocationRouteHttpServerTest natively and run-mysql.py refused it without --routing-mode.
        self.assertEqual(set(rs.ROUTING_NATIVE), set(rs.load_mysql_runner().ROUTING_SUITES))
        with self.assertRaisesRegex(AssertionError, 'routing step'):
            rs.validate_manifest(manifest({'id': 'n', 'kind': 'native', 'suites': ['LocationRouteHttpServerTest']}), 'p', SUITES, LIVE_SUITES)

    def test_live_steps_are_not_run_without_opt_in(self):
        for need in ('qwen', 'routing'):
            r = rs.live_gate({'id': 'x', 'live': need}, {'live': False})
            self.assertEqual(r['status'], 'NOT RUN')
        self.assertIsNone(rs.live_gate({'id': 'x'}, {'live': False}))

    def test_opted_in_qwen_is_blocked_when_ollama_is_down_and_nothing_is_started(self):
        with mock.patch.object(rs, 'OLLAMA', ('127.0.0.1', 1)), mock.patch.object(rs.subprocess, 'run') as run, mock.patch.object(rs.subprocess, 'Popen') as popen:
            r = rs.live_gate({'id': 'x', 'live': 'qwen'}, {'live': True})
        self.assertEqual(r['status'], 'BLOCKED')
        self.assertIn('never starts', r['reason'])
        run.assert_not_called(); popen.assert_not_called()
        with mock.patch.object(rs.socket, 'socket') as socket:
            socket.return_value.__enter__.return_value.connect_ex.return_value = 0
            self.assertIsNone(rs.live_gate({'id': 'x', 'live': 'qwen'}, {'live': True}))
            socket.return_value.__enter__.return_value.connect_ex.assert_called_once_with(rs.OLLAMA)

    def test_itinerary_routing_never_checks_ollama(self):
        with tempfile.TemporaryDirectory(dir=rs.REPO / '.runtime') as d, mock.patch.object(rs.socket, 'socket') as socket:
            graph = Path(d); registry = graph / 'registry.json'; registry.write_text('{}')
            with mock.patch.object(rs, 'OSRM_REGISTRY', registry):
                for scope in (None, 'all', 'no-qwen'):
                    self.assertIsNone(rs.live_gate({'live': 'routing', 'itineraryScope': scope},
                        {'live': True, 'graph_dir': d, 'graph_manifest': str(registry)}))
            socket.assert_not_called()

    def test_opted_in_routing_needs_registered_graph_under_runtime(self):
        self.assertEqual(rs.live_gate({'id': 'r', 'live': 'routing'}, {'live': True})['status'], 'BLOCKED')
        with tempfile.TemporaryDirectory() as d:
            graph = Path(d); (graph / 'm.json').write_text('{}')
            r = rs.live_gate({'id': 'r', 'live': 'routing'}, {'live': True, 'graph_dir': str(graph), 'graph_manifest': str(graph / 'm.json')})
        self.assertEqual(r['status'], 'BLOCKED')
        self.assertIn('.runtime', r['reason'])

    def test_not_run_live_step_keeps_the_profile_from_passing(self):
        steps = [{'id': 'a', 'kind': 'frontend'}, {'id': 'b', 'kind': 'native', 'live': 'qwen'}]
        s = rs.summarize('p', steps, {'a': {'status': 'PASS'}, 'b': {'status': 'NOT RUN', 'reason': 'x'}})
        self.assertEqual((s['status'], s['missing']), ('FAIL', ['b']))

    def test_routing_step_calls_the_routing_runner_with_graph_and_itinerary_opt_in(self):
        step = {'id': 'r', 'kind': 'routing', 'live': 'routing', 'needs': 'n', 'itineraryScope': 'all', 'script': 'scripts/operations/verify-itinerary.cjs'}
        with tempfile.TemporaryDirectory() as d, mock.patch.object(rs, 'call', return_value=(0, 1.0)) as call:
            out = Path(d)
            ctx = {'results': {'n': {'status': 'PASS'}}, 'copy': out / 'copy', 'graph_dir': d, 'graph_manifest': d}
            r = rs.run_step(step, out, ctx)
        cmd, env = call.call_args[0][0], call.call_args[0][3]
        self.assertTrue(cmd[3].endswith('run-routing-proof.py'))
        for flag in ('--reuse-evidence', '--graph-dir', '--graph-manifest', '--itinerary-live', '--browser-script'):
            self.assertIn(flag, cmd)
        self.assertEqual(cmd[cmd.index('--itinerary-scope') + 1], 'all')
        self.assertNotIn('KDRIVE_AI_LIVE_ITINERARY', env)
        self.assertEqual(r['status'], 'FAIL', 'exit 0 without a report is not a pass')
        with mock.patch.object(rs, 'call') as call:
            r = rs.run_step(step, Path('.'), {'results': {'n': {'status': 'FAIL'}}})
        self.assertEqual(r['status'], 'BLOCKED'); call.assert_not_called()

    def test_gemini_key_file_reaches_only_the_itinerary_routing_proof(self):
        itinerary = {'id': 'r', 'kind': 'routing', 'live': 'routing', 'needs': 'n', 'itineraryScope': 'all', 'script': 'scripts/operations/verify-itinerary.cjs'}
        locations = {'id': 'o', 'kind': 'routing', 'live': 'routing', 'needs': 'n', 'script': 'scripts/operations/verify-ai3-locations.cjs'}
        with tempfile.TemporaryDirectory() as d, mock.patch.object(rs, 'call', return_value=(0, 1.0)) as call:
            out = Path(d)
            ctx = {'results': {'n': {'status': 'PASS'}}, 'copy': out / 'copy', 'graph_dir': d, 'graph_manifest': d,
                   'gemini_key_env_file': str(out / 'k.env')}
            rs.run_step(itinerary, out, ctx)
            cmd = call.call_args[0][0]
            self.assertEqual(cmd[cmd.index('--gemini-key-env-file') + 1], str((out / 'k.env').resolve()))
            rs.run_step(locations, out, ctx)
            self.assertNotIn('--gemini-key-env-file', call.call_args[0][0])
            rs.run_step(itinerary, out, {**ctx, 'gemini_key_env_file': None})
            self.assertNotIn('--gemini-key-env-file', call.call_args[0][0])

    def test_live_native_step_gets_the_flow_opt_in_only_when_live(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(rs, 'call', return_value=(1, 0.1)) as call:
            ctx = {'copy': Path(d), 'results': {}}
            rs.run_step({'id': 'n', 'kind': 'native', 'suites': [LIVE_SUITES[0]], 'live': 'qwen'}, Path(d), ctx)
            self.assertEqual(call.call_args[0][3]['KDRIVE_AI_LIVE_FLOW'], 'true')
            rs.run_step({'id': 'm', 'kind': 'native', 'suites': [SUITES[0]]}, Path(d), ctx)
            self.assertNotIn('KDRIVE_AI_LIVE_FLOW', call.call_args[0][3])


class SourceTest(unittest.TestCase):
    """TS1-F: a source change during the run blocks the remaining steps and fails the profile."""

    def test_fingerprint_follows_content_and_ignores_pycache(self):
        with tempfile.TemporaryDirectory() as d:
            repo = Path(d); (repo / 'scripts/__pycache__').mkdir(parents=True)
            (repo / 'scripts/a.py').write_text('x')
            first = rs.source_fingerprint(repo)
            (repo / 'scripts/__pycache__/a.pyc').write_bytes(b'cache')
            self.assertEqual(rs.source_fingerprint(repo)['sha256'], first['sha256'])
            (repo / 'scripts/a.py').write_text('y')
            self.assertNotEqual(rs.source_fingerprint(repo)['sha256'], first['sha256'])
            self.assertEqual(first['files'], 1)

    def test_head_is_part_of_the_source(self):
        # TS1-G F-G02: the same bytes under another commit are not the same source.
        self.assertTrue(rs.same_source({'head': 'a', 'sha256': 'x'}, {'head': 'a', 'sha256': 'x'}))
        self.assertFalse(rs.same_source({'head': 'b', 'sha256': 'x'}, {'head': 'a', 'sha256': 'x'}))
        self.assertFalse(rs.same_source({'head': 'a', 'sha256': 'y'}, {'head': 'a', 'sha256': 'x'}))

    def test_fingerprint_covers_frontend_build_and_lint_inputs(self):
        # TS1-G F-G02: index.html, the lint config and public assets change what lint/build check.
        for root in ('frontend/index.html', 'frontend/eslint.config.js', 'frontend/jsconfig.json', 'frontend/public',
                     'frontend/vite.config.js', 'backend/.mvn'):
            self.assertIn(root, rs.SOURCE_ROOTS)
            self.assertTrue((rs.REPO / root).exists(), root)
        with tempfile.TemporaryDirectory() as d:
            repo = Path(d); (repo / 'frontend').mkdir()
            (repo / 'frontend/index.html').write_text('<title>a</title>')
            first = rs.source_fingerprint(repo)['sha256']
            (repo / 'frontend/index.html').write_text('<title>b</title>')
            self.assertNotEqual(rs.source_fingerprint(repo)['sha256'], first)

    def test_head_change_between_steps_blocks_the_rest(self):
        self.change_between_steps(lambda n: {'head': 'h' if n <= 2 else 'other', 'sha256': 'a', 'files': 1})

    def test_change_between_steps_blocks_the_rest(self):
        self.change_between_steps(lambda n: {'head': 'h', 'sha256': 'a' if n <= 2 else 'b', 'files': 1})

    def change_between_steps(self, at):
        prints = {'n': 0}
        def fingerprint(*_):
            prints['n'] += 1
            return at(prints['n'])
        manifest_file = rs.REPO / '.runtime' / 'ts1-f-source-test-manifest.json'
        out = rs.REPO / '.runtime' / 'ts1-f-source-test-never-kept'
        data = manifest({'id': 'h1', 'kind': 'maven-test', 'tests': ['A']}, {'id': 'h2', 'kind': 'maven-test', 'tests': ['B']})
        try:
            manifest_file.write_text(json.dumps(data))
            with mock.patch.object(rs, 'source_fingerprint', side_effect=fingerprint), mock.patch.object(rs, 'preflight'), \
                 mock.patch.object(rs, 'run_step', return_value={'status': 'PASS'}) as step, mock.patch('builtins.print'):
                code = rs.main(['--profile', 'p', '--evidence', str(out), '--manifest', str(manifest_file)])
            summary = json.loads((out / 'SUMMARY.json').read_text(encoding='utf-8'))
        finally:
            manifest_file.unlink(missing_ok=True)
            if out.exists():
                import shutil; shutil.rmtree(out)
        self.assertEqual(code, 1)
        self.assertEqual(step.call_count, 1)
        self.assertEqual([r['status'] for r in summary['steps']], ['PASS', 'BLOCKED'])
        self.assertTrue(summary['sourceChanged'])
        self.assertEqual(summary['status'], 'FAIL')


if __name__ == '__main__':
    unittest.main(verbosity=1)
