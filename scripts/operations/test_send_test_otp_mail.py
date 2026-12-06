import importlib.util
import tempfile
import unittest
from pathlib import Path

SPEC = importlib.util.spec_from_file_location('send_test_otp_mail', Path(__file__).with_name('send-test-otp-mail.py'))
mod = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(mod)


class FakeSMTP:
    instances = []

    def __init__(self, host, port, timeout):
        self.host, self.port, self.timeout, self.calls, self.sent = host, port, timeout, [], []
        FakeSMTP.instances.append(self)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.calls.append('quit')

    def starttls(self, context):
        self.calls.append('starttls')

    def login(self, user, password):
        self.calls.append(('login', user, password))

    def send_message(self, mail):
        self.calls.append('send')
        self.sent.append(mail)


class SendTestOtpMailTests(unittest.TestCase):
    def env_file(self, text):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        path = Path(folder.name) / '.env.local'
        path.write_text(text, encoding='utf-8')
        return path

    def test_only_mail_keys_are_kept_and_the_shell_wins(self):
        path = self.env_file('MAIL_USERNAME=file@example.com\nMAIL_PASSWORD="p w"\nGEMINI_API_KEY=secret\nDB_URL=x\n')
        values = mod.settings({'MAIL_USERNAME': 'shell@example.com'}, path)
        self.assertEqual({'MAIL_USERNAME': 'shell@example.com', 'MAIL_PASSWORD': 'p w', 'MAIL_HOST': 'smtp.gmail.com',
                          'MAIL_PORT': '587', 'MAIL_FROM_NAME': 'KDrive'}, values)

    def test_missing_credentials_stop_before_sending(self):
        with self.assertRaises(SystemExit):
            mod.settings({}, self.env_file('MAIL_USERNAME=a@example.com\n'))

    def test_sends_the_otp_message_over_starttls_with_login(self):
        FakeSMTP.instances.clear()
        values = mod.settings({}, self.env_file('MAIL_USERNAME=kd@example.com\nMAIL_PASSWORD=pw\n'))
        mail = mod.send('to@example.org', values, FakeSMTP, code='012345')
        smtp = FakeSMTP.instances[0]
        self.assertEqual(('smtp.gmail.com', 587, 10), (smtp.host, smtp.port, smtp.timeout))
        self.assertEqual(['starttls', ('login', 'kd@example.com', 'pw'), 'send', 'quit'], smtp.calls)
        self.assertEqual('Mã xác minh KDrive', mail['Subject'])
        self.assertEqual('to@example.org', mail['To'])
        self.assertIn('KDrive', mail['From'])
        self.assertIn('kd@example.com', mail['From'])
        body = mail.get_content()
        self.assertIn('Mã xác minh của bạn là 012345. Mã có hiệu lực trong 10 phút.', body)
        self.assertIn('thử nghiệm', body)

    def test_random_codes_have_six_digits(self):
        FakeSMTP.instances.clear()
        values = {'MAIL_HOST': 'h', 'MAIL_PORT': '25', 'MAIL_USERNAME': 'u@example.com', 'MAIL_PASSWORD': 'p',
                  'MAIL_FROM_NAME': 'KDrive'}
        body = mod.send('to@example.org', values, FakeSMTP).get_content()
        self.assertRegex(body, r'là \d{6}\. Mã có hiệu lực')

    def test_a_bad_recipient_is_refused_before_connecting(self):
        FakeSMTP.instances.clear()
        with self.assertRaises(SystemExit):
            mod.send('not an email', {'MAIL_USERNAME': 'u', 'MAIL_PASSWORD': 'p'}, FakeSMTP)
        self.assertEqual([], FakeSMTP.instances)


if __name__ == '__main__':
    unittest.main()
