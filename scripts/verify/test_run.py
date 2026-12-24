"""python -m unittest discover -s scripts/verify"""
import os
import socket
import subprocess
import unittest
from pathlib import Path

import run


class Isolation(unittest.TestCase):
    CALLER = {"Path": "x", "DB_URL": "jdbc:mysql://127.0.0.1:33385/kdrive", "DB_PASSWORD": "real", "GEMINI_API_KEY": "real",
              "MAIL_PASSWORD": "real", "MAIL_MODE": "smtp", "SPRING_DATASOURCE_URL": "jdbc:mysql://127.0.0.1:33385/kdrive"}

    def test_the_callers_database_and_keys_never_reach_the_test_copy(self):
        env = run.backend_env(self.CALLER, Path("C:/tmp/x"), "p")
        self.assertTrue(env["DB_URL"].startswith("jdbc:h2:file:C:/tmp/x/db;"))
        self.assertEqual("", env["DB_PASSWORD"])
        self.assertEqual("dev-log", env["MAIL_MODE"])
        self.assertEqual("none", env["AI_CHAT_PROVIDER"])
        self.assertNotIn("real", env.values())
        self.assertFalse([v for v in env.values() if "33385" in v])
        self.assertEqual("x", env["Path"])
        self.assertTrue(env["LICENSE_PHOTO_DIRECTORY"].startswith("C:/tmp/x/"))

    def test_an_occupied_port_is_reported(self):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            s.listen()
            self.assertEqual([s.getsockname()[1]], run.busy_ports([s.getsockname()[1]]))

    def test_the_flows_refuse_any_other_address(self):
        for web in ("http://127.0.0.1:5173", "https://example.test", ""):
            env = {**os.environ, "VERIFY_WEB": web, "VERIFY_API": "http://127.0.0.1:8300/api/v1", "VERIFY_PLAYWRIGHT": "none"}
            for flow in run.FLOWS.values():
                result = subprocess.run(["node", str(run.ROOT / "scripts/verify" / flow)], env=env, capture_output=True, text=True, encoding="utf-8")
                self.assertNotEqual(0, result.returncode)
                self.assertIn("run.py", result.stderr)


if __name__ == "__main__":
    unittest.main()
