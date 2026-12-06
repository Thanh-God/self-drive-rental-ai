"""Send one test KDrive verification email through the configured SMTP account, without the website or its database.

  python -X utf8 scripts/operations/send-test-otp-mail.py --to someone@example.com

Same server settings and message as SmtpEmailOtpSender (MAIL_MODE=smtp): STARTTLS on MAIL_HOST:MAIL_PORT
(smtp.gmail.com:587 by default), sender name MAIL_FROM_NAME (KDrive), subject "Mã xác minh KDrive" and the OTP body,
with a random 6-digit code marked as a test. Settings come from the shell first, then backend/.env.local; only the
MAIL_* keys below are kept. The password and the code are never printed, logged or written to a file: the recipient
reads the code in the mailbox. No account is created and nothing is written to any database.
"""
import argparse
import os
import re
import secrets
import smtplib
import ssl
import sys
from email.headerregistry import Address
from email.message import EmailMessage
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
ENV_FILE = REPO / 'backend' / '.env.local'
KEYS = ('MAIL_HOST', 'MAIL_PORT', 'MAIL_USERNAME', 'MAIL_PASSWORD', 'MAIL_FROM_NAME')
LINE = re.compile(r'^\s*(?:export\s+)?([A-Z_]+)\s*=(.*)$')
EMAIL = re.compile(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')
OTP_TTL_MINUTES = 10


def settings(environ=os.environ, env_file=ENV_FILE):
    """MAIL_* settings: shell wins over the env file; other keys of the file are not kept."""
    values = {}
    if Path(env_file).is_file():
        for line in Path(env_file).read_text(encoding='utf-8').splitlines():
            m = LINE.match(line)
            if m and m.group(1) in KEYS:
                values[m.group(1)] = m.group(2).strip().strip('"').strip("'")
    for key in KEYS:
        if environ.get(key, '').strip():
            values[key] = environ[key].strip()
    for key in ('MAIL_USERNAME', 'MAIL_PASSWORD'):
        if not values.get(key):
            raise SystemExit(f'Missing SMTP setting: {key}')
    values.setdefault('MAIL_HOST', 'smtp.gmail.com')
    values.setdefault('MAIL_PORT', '587')
    values.setdefault('MAIL_FROM_NAME', 'KDrive')
    return values


def message(sender, from_name, recipient, code):
    """The SmtpEmailOtpSender message, with a line saying it is a test."""
    mail = EmailMessage()
    mail['From'] = Address(display_name=from_name, addr_spec=sender)
    mail['To'] = recipient
    mail['Subject'] = 'Mã xác minh KDrive'
    mail.set_content(f'Mã xác minh của bạn là {code}. Mã có hiệu lực trong {OTP_TTL_MINUTES} phút.\n'
                     'Nếu bạn không đăng ký, hãy bỏ qua email này.\n\n'
                     '(Email thử nghiệm gửi từ môi trường phát triển KDrive; mã này không dùng để đăng nhập.)',
                     charset='utf-8')
    return mail


def send(recipient, values, smtp_class=smtplib.SMTP, code=None):
    if not EMAIL.match(recipient or ''):
        raise SystemExit('--to must be one email address')
    code = code or f'{secrets.randbelow(1_000_000):06d}'
    mail = message(values['MAIL_USERNAME'], values['MAIL_FROM_NAME'], recipient, code)
    with smtp_class(values['MAIL_HOST'], int(values['MAIL_PORT']), timeout=10) as smtp:
        smtp.starttls(context=ssl.create_default_context())
        smtp.login(values['MAIL_USERNAME'], values['MAIL_PASSWORD'])
        smtp.send_message(mail)
    return mail


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--to', required=True)
    args = parser.parse_args(argv)
    values = settings()
    try:
        send(args.to, values)
    except (smtplib.SMTPException, OSError) as error:
        print(f'send failed: {type(error).__name__}', file=sys.stderr)
        return 1
    print(f'sent: host={values["MAIL_HOST"]}:{values["MAIL_PORT"]} to={args.to} subject="Mã xác minh KDrive"')
    return 0


if __name__ == '__main__':
    sys.exit(main())
