"""python -m unittest discover -s scripts/verify"""
import contextlib
import io
import os
import re
import socket
import subprocess
import tempfile
import unittest
from unittest import mock
from pathlib import Path

import coverage
import run


class Isolation(unittest.TestCase):
    CALLER = {"Path": "x", "DB_URL": "jdbc:mysql://127.0.0.1:33385/kdrive", "DB_PASSWORD": "real", "GEMINI_API_KEY": "real",
              "MAIL_PASSWORD": "real", "MAIL_MODE": "smtp", "SPRING_DATASOURCE_URL": "jdbc:mysql://127.0.0.1:33385/kdrive"}

    def test_the_callers_database_and_keys_never_reach_the_test_copy(self):
        for full in (False, True):
            with self.subTest(full=full):
                self.isolated(run.backend_env(self.CALLER, Path("C:/tmp/x"), "p", full))

    def isolated(self, env):
        self.assertTrue(env["DB_URL"].startswith("jdbc:h2:file:C:/tmp/x/db;"))
        self.assertEqual("", env["DB_PASSWORD"])
        self.assertEqual("dev-log", env["MAIL_MODE"])
        self.assertEqual("true", env["BOOKING_MAIL_ENABLED"])  # written to the log, never sent
        self.assertEqual("none", env["AI_CHAT_PROVIDER"])
        self.assertNotIn("real", env.values())
        self.assertFalse([v for v in env.values() if "33385" in v])
        self.assertEqual("x", env["Path"])
        self.assertTrue(env["LICENSE_PHOTO_DIRECTORY"].startswith("C:/tmp/x/"))

    def test_every_flow_runs_exactly_once_and_the_clock_mover_runs_last(self):
        planned = [flow for flows in run.groups_for("all").values() for flow in flows]
        self.assertEqual(sorted(run.FLOWS), sorted(planned))
        for flows in run.GROUPS.values():
            for flow in flows[:-1]:
                self.assertNotIn("jump(", (run.ROOT / "scripts/verify" / run.FLOWS[flow]).read_text(encoding="utf-8"))
        self.assertEqual({"có cọc và ảnh xe": ["swap"]}, run.groups_for("swap"))

    def test_only_the_full_copy_asks_for_a_deposit_and_photos(self):
        basic, full = (run.backend_env({}, Path("C:/tmp/x"), "p", f) for f in (False, True))
        self.assertEqual(["false", "true"], [e["CONDITION_PHOTOS_REQUIRED"] for e in (basic, full)])
        self.assertEqual([None, "true"], [e.get("DEPOSIT_ENABLED") for e in (basic, full)])

    def test_the_movable_clock_stays_out_of_the_product(self):
        self.assertFalse([p for p in (run.ROOT / "backend/src").rglob("*.java") if "VERIFY_CLOCK" in p.read_text(encoding="utf-8")])

    def test_an_occupied_port_is_reported(self):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            s.listen()
            self.assertEqual([s.getsockname()[1]], run.busy_ports([s.getsockname()[1]]))

    def test_a_jar_in_use_stops_the_build_and_is_left_alone(self):
        with tempfile.TemporaryDirectory() as folder:
            jar = Path(folder) / "kdrive-x.jar"
            run.refuse_when_in_use(jar)  # nothing built yet
            jar.write_bytes(b"site")
            run.refuse_when_in_use(jar)
            self.assertEqual([jar], list(Path(folder).iterdir()))
            with mock.patch.object(Path, "rename", side_effect=PermissionError), self.assertRaisesRegex(SystemExit, "Website đang chạy"):
                run.refuse_when_in_use(jar)
            self.assertEqual(b"site", jar.read_bytes())

    def test_the_flows_refuse_any_other_address(self):
        for web in ("http://127.0.0.1:5173", "https://example.test", ""):
            env = {**os.environ, "VERIFY_WEB": web, "VERIFY_API": "http://127.0.0.1:8300/api/v1", "VERIFY_PLAYWRIGHT": "none"}
            for flow in run.FLOWS.values():
                result = subprocess.run(["node", str(run.ROOT / "scripts/verify" / flow)], env=env, capture_output=True, text=True, encoding="utf-8")
                self.assertNotEqual(0, result.returncode)
                self.assertIn("run.py", result.stderr)


class Coverage(unittest.TestCase):
    ENDPOINTS = {("GET", "/vehicles/{id}"), ("GET", "/vehicles/search"), ("PUT", "/admin/{kind:brands|sizes}/{id}"), ("GET", "/health")}

    def calls(self, *lines):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        (Path(folder.name) / "1").mkdir()
        (Path(folder.name) / "1/calls.jsonl").write_text("\n".join(lines), encoding="utf-8")
        return folder.name

    def test_only_an_answered_call_counts_and_a_fixed_word_wins(self):
        run_dir = self.calls('["GET","/vehicles/search",200]', '["PUT","/admin/brands/x",409]')
        used, missing, _ = coverage.report(run_dir, self.ENDPOINTS, {("GET", "/health"): "x"})
        self.assertEqual({("GET", "/vehicles/search")}, used)
        self.assertEqual([("PUT", "/admin/{kind:brands|sizes}/{id}"), ("GET", "/vehicles/{id}")], missing)

    def test_a_placeholder_keeps_its_choices(self):
        self.assertIsNone(coverage.owner("PUT", "/admin/users/x", self.ENDPOINTS))
        self.assertEqual("/admin/{kind:brands|sizes}/{id}", coverage.owner("PUT", "/admin/sizes/x", self.ENDPOINTS)[1])

    def test_an_exemption_that_is_used_or_unknown_is_reported(self):
        run_dir = self.calls('["GET","/health",200]')
        self.assertEqual([("GET", "/gone"), ("GET", "/health")], coverage.report(run_dir, self.ENDPOINTS, {("GET", "/health"): "x", ("GET", "/gone"): "x"})[2])

    def test_a_missing_or_stale_line_fails_the_run_and_a_full_table_passes(self):
        run_dir = self.calls('["GET","/vehicles/search",200]')
        with mock.patch.object(coverage, "declared", return_value={("GET", "/vehicles/search"), ("GET", "/health")}), contextlib.redirect_stdout(io.StringIO()):
            for exempt, good in (({}, False), ({("GET", "/health"): "x"}, True), ({("GET", "/health"): "x", ("GET", "/vehicles/search"): "x"}, False)):
                with mock.patch.object(coverage, "EXEMPT", exempt):
                    self.assertEqual(good, coverage.show(run_dir))

    def test_the_real_list_is_read_whole_and_every_exemption_says_why(self):
        source = coverage.MATRIX.read_text(encoding="utf-8")
        count = int(re.search(r"assertEquals\((\d+), actual\.size\(\)\)", source).group(1))
        self.assertEqual(count, len(coverage.declared()))
        self.assertTrue(all(reason.strip() for reason in coverage.EXEMPT.values()))


class ServerErrors(unittest.TestCase):
    def group(self, before, at_stop):
        """Runs one group whose server logs `before` while the flow runs and `at_stop` once told to stop."""
        with tempfile.TemporaryDirectory() as tmp:
            part = Path(tmp)
            log = part / "backend.log"
            write = lambda text: log.write_text(log.read_text(encoding="utf-8") + text, encoding="utf-8")
            server = mock.Mock(**{"terminate.side_effect": lambda: write(at_stop)})
            flow = lambda *_, **__: (write(before), mock.Mock(returncode=0))[1]
            with mock.patch.object(run, "HOME", part), mock.patch.object(run, "wait_ready"), mock.patch.object(run, "verify_sample_customer"), \
                    mock.patch.object(run.subprocess, "Popen", return_value=server), mock.patch.object(run.subprocess, "run", side_effect=flow), \
                    contextlib.redirect_stdout(io.StringIO()):
                return run.run_group(mock.Mock(serve=False), part, part, "pw", part / "h2.jar", ["core"], full=False)

    def test_an_error_during_the_flows_fails_but_one_from_shutting_down_does_not(self):
        line = "2026-12-26T12:29:03Z ERROR 1 --- [scheduling-2] SqlExceptionHelper : Database is already closed\n"
        self.assertEqual([], self.group("", line * 2))
        self.assertEqual(["backend ghi lỗi"], self.group(line, ""))
        self.assertEqual([], self.group("1 ERROR 1 SqlExceptionHelper: FOREIGN KEY x REFERENCES public.branches(id)\n", ""))


if __name__ == "__main__":
    unittest.main()
