"""SMTP runner guards with synthetic settings only; no services or real env files."""
import argparse
import contextlib
import importlib.util
import io
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location('browser_mail_runner', Path(__file__).with_name('run-browser.py'))
runner = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(runner)
PROOF = runner.REPO / 'scripts/operations/verify-email-otp-smtp.cjs'


class BrowserMailTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.settings = self.root / 'synthetic-settings.txt'
        self.settings.write_text('MAIL_USERNAME=synthetic-sender@example.test\nMAIL_PASSWORD=synthetic-password\n', encoding='utf-8')

    def args(self, *extra):
        parser = argparse.ArgumentParser()
        runner.add_mail_arguments(parser)
        return parser.parse_args(extra)

    def smtp_args(self, *extra):
        return self.args('--mail', 'smtp', '--mail-env-file', str(self.settings), '--headed',
                         '--otp-recipient', 'synthetic-recipient@example.test', *extra)

    def refusal(self, extra, expected):
        evidence = self.root / 'must-not-exist'
        argv = ['run-browser.py', '--backend-root', 'unused', '--backend-evidence', 'unused',
                '--evidence', str(evidence), '--browser-script', str(PROOF), *extra]
        # Actual entrypoint must refuse before reading native evidence, spawning or using a socket.
        with patch.object(sys, 'argv', argv), patch.object(runner.subprocess, 'run') as run, \
                patch.object(runner.subprocess, 'Popen') as spawn, patch.object(runner.socket, 'socket') as sock, \
                contextlib.redirect_stderr(io.StringIO()) as err, contextlib.redirect_stdout(io.StringIO()) as out:
            with self.assertRaises(SystemExit) as raised:
                runner.main()
        message = err.getvalue() + out.getvalue() + str(raised.exception)
        self.assertIn(expected, message)
        run.assert_not_called(); spawn.assert_not_called(); sock.assert_not_called()
        self.assertFalse(evidence.exists())
        self.assertNotIn('synthetic-password', message)
        return message

    def test_smtp_settings_are_scrubbed_from_the_run_config_after_the_run(self):
        config = self.root / 'application.private.properties'
        config.write_text('server.port=8300\napp.mail.mode=smtp\napp.mail.username=u@example.com\n'
                          'app.mail.password=synthetic\napp.email-otp-secret=x\n', encoding='utf-8')
        runner.scrub_mail_settings(config)
        self.assertEqual('server.port=8300\napp.mail.mode=smtp\napp.email-otp-secret=x\n',
                         config.read_text(encoding='utf-8'))
        runner.scrub_mail_settings(self.root / 'missing.properties')

    def test_default_remains_dev_log(self):
        args = self.args()
        self.assertEqual('app.mail.mode=dev-log\n', runner.mail_settings(args, Path('verify-browser.cjs')))
        self.assertEqual(600, args.manual_otp_timeout_seconds)
        self.assertFalse(args.headed)

    def test_allowlist_file_only_and_exact_properties(self):
        self.settings.write_text('DB_PASSWORD=do-not-copy\nMAIL_UNKNOWN=do-not-copy\n'
                                 'export MAIL_HOST="mail.example.test"\nMAIL_PORT=2525\n'
                                 "MAIL_USERNAME='synthetic-sender@example.test'\nMAIL_PASSWORD=synthetic-password\n"
                                 'MAIL_FROM_NAME=Fixture Sender\n', encoding='utf-8')
        with patch.dict(os.environ, {'MAIL_PASSWORD': 'ambient-must-not-win'}), \
                contextlib.redirect_stdout(io.StringIO()) as out, contextlib.redirect_stderr(io.StringIO()) as err:
            actual = runner.mail_settings(self.smtp_args(), PROOF)
        self.assertEqual('app.mail.mode=smtp\napp.mail.host=mail.example.test\napp.mail.port=2525\n'
                         'app.mail.username=synthetic-sender@example.test\napp.mail.password=synthetic-password\n'
                         'app.mail.from-name=Fixture\\ Sender\n', actual)
        self.assertEqual('', out.getvalue() + err.getvalue())

    def test_java_property_escaping(self):
        self.assertEqual(r'a\\b\u000aapp.mail.mode=dev-log\u000d\u0009\ \u0110\ud83d\ude00',
                         runner.property_value('a\\b\napp.mail.mode=dev-log\r\t Đ😀'))

    def test_missing_credentials_refused_before_start(self):
        for missing in ('MAIL_USERNAME', 'MAIL_PASSWORD'):
            with self.subTest(missing=missing):
                other = 'MAIL_PASSWORD' if missing == 'MAIL_USERNAME' else 'MAIL_USERNAME'
                self.settings.write_text(other + '=synthetic-value\n', encoding='utf-8')
                self.refusal(['--mail', 'smtp', '--headed', '--mail-env-file', str(self.settings),
                              '--otp-recipient', 'synthetic-recipient@example.test'], 'Missing SMTP setting: ' + missing)

    def test_smtp_requires_file_and_recipient_before_start(self):
        for extra in ([], ['--otp-recipient', 'someone@example.test'], ['--mail-env-file', str(self.settings)]):
            with self.subTest(extra=extra):
                self.refusal(['--mail', 'smtp', '--headed', *extra], 'SMTP requires --mail-env-file and --otp-recipient')

    def test_bad_recipient_refused_without_echo(self):
        for email in ('not-an-email', 'a@example.test\nInjected', "a'@example.test", 'a@example.test,b@example.test'):
            with self.subTest(email=email):
                message = self.refusal(['--otp-recipient', email], 'OTP recipient must be one email address')
                self.assertNotIn(email, message)

    def test_timeout_bounds_before_start(self):
        for seconds in ('0', '-1', '1801'):
            self.refusal(['--manual-otp-timeout-seconds', seconds], 'Manual OTP timeout must be 1..1800 seconds')
        for seconds in ('1', '1800'):
            self.assertEqual('app.mail.mode=dev-log\n', runner.mail_settings(self.args('--manual-otp-timeout-seconds', seconds), Path('verify-browser.cjs')))

    def test_requires_bounded_proof_and_headed(self):
        with self.assertRaisesRegex(ValueError, 'bounded SMTP proof'):
            runner.mail_settings(self.smtp_args(), Path('verify-email-otp.cjs'))
        args = self.smtp_args(); args.headed = False
        with self.assertRaisesRegex(ValueError, 'requires --headed'):
            runner.mail_settings(args, PROOF)
        with self.assertRaisesRegex(ValueError, 'requires SMTP mode'):
            runner.mail_settings(self.args(), PROOF)
        with self.assertRaisesRegex(ValueError, 'requires SMTP mode'):
            runner.mail_settings(self.args('--mail-env-file', str(self.settings)), Path('verify-browser.cjs'))

    def test_missing_file_and_invalid_port_safe_errors(self):
        args = self.smtp_args(); args.mail_env_file = str(self.root / 'absent')
        with self.assertRaisesRegex(ValueError, 'settings file is missing'):
            runner.mail_settings(args, PROOF)
        for port in ('0', '65536', 'not-a-port', '１２３'):
            self.settings.write_text('MAIL_USERNAME=sender@example.test\nMAIL_PASSWORD=synthetic-password\nMAIL_PORT=' + port, encoding='utf-8')
            with self.assertRaisesRegex(ValueError, '^Invalid SMTP port$'):
                runner.mail_settings(self.smtp_args(), PROOF)

    def test_child_environment_has_controls_not_smtp_secrets(self):
        self.assertEqual({'KDRIVE_MAIL_MODE': 'smtp', 'KDRIVE_OTP_RECIPIENT': 'synthetic-recipient@example.test',
                          'KDRIVE_HEADED': '1', 'KDRIVE_MANUAL_OTP_TIMEOUT_SECONDS': '1800'},
                         runner.browser_environment(self.smtp_args('--manual-otp-timeout-seconds', '1800')))

    def test_private_properties_and_public_logs_separated(self):
        args = self.smtp_args('--manual-otp-timeout-seconds', '1800')
        private = self.root / 'application.private.properties'
        private.write_text(runner.mail_settings(args, PROOF), encoding='utf-8')
        self.assertIn('app.mail.password=synthetic-password\n', private.read_text())
        self.assertEqual(subprocess.DEVNULL, runner.backend_output('smtp', self.root))
        secret_bytes = b'synthetic-password synthetic-sender@example.test synthetic-recipient@example.test'
        with patch.object(runner.subprocess, 'run', return_value=subprocess.CompletedProcess([], 0, secret_bytes, secret_bytes)) as run:
            runner.run_browser(PROOF, args, runner.browser_environment(args), self.root)
        self.assertFalse(run.call_args.kwargs['capture_output'])
        self.assertEqual(1980, run.call_args.kwargs['timeout'])
        for name in ('backend.log', 'browser.log', 'browser-exit.txt'):
            for value in ('synthetic-password', 'synthetic-sender@example.test', 'synthetic-recipient@example.test'):
                self.assertNotIn(value, (self.root / name).read_text())

    def test_browser_failure_and_timeout_are_not_pass(self):
        with patch.object(runner.subprocess, 'run', return_value=subprocess.CompletedProcess([], 1, b'private', b'private')):
            with self.assertRaisesRegex(RuntimeError, 'Browser failure'):
                runner.run_browser(PROOF, self.smtp_args(), {}, self.root)
        self.assertEqual('1', (self.root / 'browser-exit.txt').read_text())
        with patch.object(runner.subprocess, 'run', side_effect=subprocess.TimeoutExpired(['private'], 1, b'private')):
            with self.assertRaisesRegex(RuntimeError, '^Browser deadline exceeded; private output omitted$'):
                runner.run_browser(PROOF, self.smtp_args(), {}, self.root)

    def test_dev_log_capture_unchanged(self):
        handle = runner.backend_output('dev-log', self.root)
        with handle: handle.write(b'dev log')
        with patch.object(runner.subprocess, 'run', return_value=subprocess.CompletedProcess([], 0, b'normal', b' output')) as run:
            runner.run_browser(PROOF, self.args(), {}, self.root)
        self.assertTrue(run.call_args.kwargs['capture_output'])
        self.assertEqual(600, run.call_args.kwargs['timeout'])
        self.assertEqual('normal output', (self.root / 'browser.log').read_text())


if __name__ == '__main__':
    unittest.main()
