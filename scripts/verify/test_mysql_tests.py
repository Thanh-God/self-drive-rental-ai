"""python -m unittest discover -s scripts/verify"""
import re
import tempfile
import unittest
from pathlib import Path

import mysql_tests as m


class MySqlRunner(unittest.TestCase):
    def test_every_test_class_that_waits_for_mysql_is_in_the_list(self):
        listed = {t.split("#")[0] for t, _ in m.GROUPS}
        gate = re.compile(r'EnabledIfEnvironmentVariable\(\s*named\s*=\s*"KDRIVE_(TEST_DB|MIGRATION_MYSQL)_URL"|assumeTrue\([^;]*(KDRIVE_TEST_DB_URL|jdbc:mysql)')
        waiting = {p.stem for p in m.TESTS.rglob("*.java") if gate.search(p.read_text(encoding="utf-8"))}
        self.assertGreaterEqual(len(waiting), 12)
        self.assertEqual(set(), waiting - listed)

    def test_the_callers_database_never_reaches_the_tests(self):
        env = m.test_env({"PATH": "x", "DB_URL": "jdbc:mysql://127.0.0.1:33385/kdrive", "SPRING_DATASOURCE_PASSWORD": "real"}, "j", 40000, "kdrive_ci_a", "p", "t")
        self.assertEqual("jdbc:mysql://127.0.0.1:40000/kdrive_ci_a", env["KDRIVE_TEST_DB_URL"].split("?")[0])
        self.assertFalse([v for v in env.values() if "33385" in v or v == "real"])

    def test_skipped_missing_or_failed_tests_are_not_a_pass(self):
        with tempfile.TemporaryDirectory() as folder:
            report = Path(folder) / "r.xml"
            self.assertIsNotNone(m.result(report)[1])
            for attributes, passes in (("5 0 0 0", True), ("5 0 0 1", False), ("5 1 0 0", False), ("5 0 1 0", False), ("0 0 0 0", False)):
                a, b, c, d = attributes.split()
                report.write_text(f'<testsuite tests="{a}" failures="{b}" errors="{c}" skipped="{d}"/>', encoding="utf-8")
                self.assertEqual(passes, m.result(report)[1] is None, attributes)


if __name__ == "__main__":
    unittest.main()
