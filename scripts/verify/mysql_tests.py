"""Run the backend tests that need a real MySQL: row locks, simultaneous requests and migrations on existing data.

    python scripts/verify/mysql_tests.py                          every group
    python scripts/verify/mysql_tests.py --only MySqlMigrationTest

Needs Docker. Starts its own MySQL on a free port with its data in memory, and removes it at the end. The website
database is never used: each group gets a new schema on this server, and the tests check a token before writing.
Logs go to .runtime/verify/mysql-<time>/.
"""
import argparse
import os
import secrets
import shutil
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from datetime import datetime

from run import HOME, ROOT, clean_env, java_home

IMAGE = "mysql:8.4.11@sha256:6ea90827b1100f8f2ae306a539f86d2c264a26ed435a2a9f75551dd5c3aeb242"
MARKER = "kdrive_ci_marker.__kdrive_test_fixture_marker"  # in its own schema: Flyway refuses a schema that is not empty
PREFIX = "kdrive_ci_"
TESTS = ROOT / "backend/src/test"
REPORTS = ROOT / "backend/target/surefire-reports"
GUARD = "CancelBoundaryGuardUnitTest#liveProbeFailsClosedWhen"
BOOT = "CancelBoundaryBootstrapNegativeTest"
# (tests, options). Options: marker=False gives the schema no safety token, token=False expects another token,
# same=True reuses the previous group's schema, anything else is an environment variable.
GROUPS = [
    ("MySqlMigrationTest", {}),
    ("ConcurrencyAndRaceTest", {}),
    ("ContractAcceptanceRaceTest", {}),
    ("BranchClosureBookingTest", {}),
    ("ExtensionHttpTest", {}),
    ("ChildSeatHttpTest", {}),
    ("SecondDriverHttpTest", {}),
    ("WeekendHolidayPriceHttpTest", {}),
    ("ServiceReminderHttpTest", {}),
    ("DepositHttpTest", {}),
    ("QrDemoHttpTest", {}),
    ("RescheduleHttpTest", {}),
    ("VehicleSwapHttpTest", {}),
    ("ReturnSettlementHttpTest", {}),
    ("ReturnReceiptHttpTest", {}),
    ("SurchargeHttpTest", {}),
    ("RentalBalanceHttpTest", {}),
    ("RentalBalanceRefundHttpTest", {}),
    ("OneActiveBookingHttpTest", {}),
    ("ScheduleProtectionHttpTest", {}),
    ("EmailVerificationHttpTest", {}),
    ("RoleJourneyHttpTest", {}),
    ("OperationalReportMySqlTest", {}),
    ("ItineraryStorageIntegrationTest", {}),
    ("LocationPilotImporterMySqlTest", {}),
    ("VehicleAmenityHttpServerTest", {}),
    ("VehicleCatalogHttpServerTest", {}),
    ("VehicleImageHttpServerTest", {}),
    ("RouteVersionGuardTest", {}),
    ("CancelBoundaryFlywayHistoryTest", {"same": True}),
    (GUARD + "MarkerTokenMismatchedOnLiveMySQL", {}),
    (GUARD + "ActualSchemaMismatchedOnLiveMySQL", {}),
    (GUARD + "MarkerMissingOnLiveMySQL", {"marker": False}),
    (BOOT, {"KDRIVE_TEST_BOOTSTRAP_CASE": "target-mismatch"}),
    (BOOT, {"KDRIVE_TEST_BOOTSTRAP_CASE": "wrong-token", "token": False}),
    (BOOT, {"KDRIVE_TEST_BOOTSTRAP_CASE": "missing-marker", "marker": False}),
]


def test_env(source, java, port, schema, password, token):
    url = f"jdbc:mysql://127.0.0.1:{port}/%s?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC"
    return clean_env(
        source, JAVA_HOME=java, KDRIVE_PILOT_PYTHON=sys.executable,
        KDRIVE_TEST_DB_URL=url % schema, KDRIVE_TEST_DB_USER="root", KDRIVE_TEST_DB_PASSWORD=password,
        KDRIVE_TEST_REQUIRED_SCHEMA_PREFIX=PREFIX, KDRIVE_TEST_FIXTURE_MARKER_TOKEN=token,
        KDRIVE_TEST_EXPECTED_HOST="127.0.0.1", KDRIVE_TEST_EXPECTED_PORT=port, KDRIVE_TEST_EXPECTED_SCHEMA=schema,
        KDRIVE_TEST_MARKER_SCHEMA=MARKER.split(".")[0])


def result(report):
    """(tests run, problem). A skipped test counts as a problem: nothing in GROUPS may be skipped."""
    if not report.is_file():
        return 0, "không có kết quả"
    root = ET.parse(report).getroot()
    total, failures, errors, skipped = (int(root.get(k, "0")) for k in ("tests", "failures", "errors", "skipped"))
    if not total or failures or errors or skipped:
        return total, f"{total} test, {failures + errors} lỗi, {skipped} bỏ qua"
    return total, None


class Server:
    def __init__(self):
        self.name, self.password = "kdrive-verify-mysql-" + secrets.token_hex(4), secrets.token_hex(16)
        self.env = {**os.environ, "MYSQL_ROOT_PASSWORD": self.password, "MYSQL_PWD": self.password}

    def docker(self, *args, check=True):
        done = subprocess.run(["docker", *args], env=self.env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=300)
        if check and done.returncode:
            raise SystemExit(f"HỎNG: docker {args[0]}: {done.stderr.strip()[-500:]}")
        return done

    def sql(self, statement, check=True):
        return self.docker("exec", "-e", "MYSQL_PWD", self.name, "mysql", "-h127.0.0.1", "-uroot", "-e", statement, check=check)

    def __enter__(self):
        try:
            self.docker("run", "-d", "--rm", "--name", self.name, "--tmpfs", "/var/lib/mysql", "-p", "127.0.0.1::3306", "-e", "MYSQL_ROOT_PASSWORD", IMAGE)
            self.port = int(self.docker("port", self.name, "3306/tcp").stdout.strip().rsplit(":", 1)[1])
            deadline = time.monotonic() + 120
            while self.sql("SELECT 1", check=False).returncode:
                if time.monotonic() > deadline:
                    raise SystemExit("HỎNG: MySQL chưa sẵn sàng sau 120 giây.")
                time.sleep(1)
            self.sql(f"CREATE DATABASE {MARKER.split('.')[0]}; CREATE TABLE {MARKER} (target_schema VARCHAR(64) PRIMARY KEY, marker_token VARCHAR(64) NOT NULL)")
            return self
        except BaseException:
            self.__exit__()
            raise

    def __exit__(self, *_):
        self.docker("rm", "-f", "-v", self.name, check=False)

    def schema(self, token):
        name = PREFIX + secrets.token_hex(6)
        self.sql(f"CREATE DATABASE {name} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci")
        if token:
            self.sql(f"INSERT INTO {MARKER} VALUES ('{name}', '{token}')")
        return name


def historical_migrations(folder):
    """V2 as it was before release, beside the unchanged V1: one test proves a half-applied V2 is never retried."""
    folder.mkdir()
    shutil.copy(ROOT / "backend/src/main/resources/db/migration/V1__rental_schema.sql", folder)
    shutil.copy(TESTS / "resources/db/historical/V2__incident_audit_and_review_vehicle.sql", folder)
    return folder


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--only", choices=sorted({t.split("#")[0] for t, _ in GROUPS}))
    args = parser.parse_args()
    java = java_home(os.environ)
    run_dir = HOME / ("mysql-" + datetime.now().strftime("%Y%m%d-%H%M%S"))
    run_dir.mkdir(parents=True)
    maven = [str(ROOT / "backend" / ("mvnw.cmd" if os.name == "nt" else "mvnw")), "-B", "-ntp"]

    def mvn(name, env, *goals):
        with open(run_dir / name, "w", encoding="utf-8") as log:
            return subprocess.run([*maven, *goals], cwd=ROOT / "backend", env=env, stdout=log, stderr=subprocess.STDOUT, timeout=600).returncode

    print("- Biên dịch test...", flush=True)
    if mvn("compile.log", clean_env(os.environ, JAVA_HOME=java), "test-compile"):
        raise SystemExit(f"HỎNG: biên dịch. Xem {run_dir / 'compile.log'}")
    history, total, failed, schema = historical_migrations(run_dir / "historical"), 0, [], None
    print("- Bật MySQL tạm...", flush=True)
    with Server() as server:
        token = secrets.token_hex(16)
        for number, (tests, options) in enumerate(GROUPS, 1):
            name, options = tests.split("#")[0], dict(options)
            if args.only and name != args.only:
                continue
            marker, right, same = options.pop("marker", True), options.pop("token", True), options.pop("same", False)
            if not (same and schema):
                schema = server.schema(token if marker else None)
            env = test_env(os.environ, java, server.port, schema, server.password, token if right else "another-token")
            env.update(options)
            if not marker:
                del env["KDRIVE_TEST_MARKER_SCHEMA"]  # look for the token inside the schema, where there is none
            if name == "MySqlMigrationTest":
                env.update(KDRIVE_MIGRATION_MYSQL_URL=env["KDRIVE_TEST_DB_URL"].replace(f"/{schema}?", "/mysql?"),
                           KDRIVE_MIGRATION_MYSQL_USER="root", KDRIVE_MIGRATION_MYSQL_PASSWORD=server.password,
                           KDRIVE_HISTORICAL_MIGRATION_DIR=str(history))
            report = REPORTS / f"TEST-com.carrental.{name}.xml"
            report.unlink(missing_ok=True)
            started = time.monotonic()
            log = f"{number:02}-{name}.log"
            code = mvn(log, env, "surefire:test", f"-Dtest={tests}")
            count, problem = result(report)
            total += count
            label = tests + "".join(f" [{v}]" for v in options.values())
            if code or problem:
                failed.append(label)
                print(f"  HỎNG {label}: {problem or f'mã {code}'}")
                lines = (run_dir / log).read_text(encoding="utf-8", errors="replace").splitlines()
                print("\n".join(l[:300] for l in lines if l.startswith("[ERROR]"))[:3000], flush=True)
            else:
                print(f"  ok {label}: {count} test, {time.monotonic() - started:.0f} giây", flush=True)
    print(f"\n{'HỎNG: ' + ', '.join(failed) if failed else 'ĐẠT'} · {total} test trên MySQL · nhật ký: {run_dir}")
    return 1 if failed or not total else 0


if __name__ == "__main__":
    raise SystemExit(main())
