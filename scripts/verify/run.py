"""Start KDrive on a throwaway H2 database, drive it in a real browser, then stop it.

    python scripts/verify/run.py                 build, run every flow, stop
    python scripts/verify/run.py --flow core     one flow only (any name in FLOWS below)
    python scripts/verify/run.py --serve         build and keep running, for looking around by hand
                                                 (add --flow late for the copy with deposit and photos on)
    python scripts/verify/run.py --stop          stop the copy started with --serve (Ctrl+C works too)
    python scripts/verify/run.py --skip-build    reuse the previous build (only when no source changed)

The website database is out of reach: the backend gets a fixed environment with its own H2 file, never the caller's
DB_URL or a .env file. Logs, screenshots and sample accounts go to .runtime/verify/<time>/.
"""
import argparse
import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
import time
import urllib.request
import zipfile
from datetime import datetime
from pathlib import Path

import coverage

ROOT = Path(__file__).resolve().parents[2]
HOME = ROOT / ".runtime" / "verify"
API_PORT, WEB_PORT = 8300, 5300
API, WEB = f"http://127.0.0.1:{API_PORT}", f"http://127.0.0.1:{WEB_PORT}"
FLOWS = {"core": "flow-core.cjs", "account": "flow-account.cjs", "pages": "flow-pages.cjs", "deposit": "flow-deposit.cjs", "swap": "flow-swap.cjs", "late": "flow-late.cjs",
         "noshow": "flow-noshow.cjs", "fleet": "flow-fleet.cjs", "office": "flow-office.cjs", "refuse": "flow-refuse.cjs", "customer": "flow-customer.cjs", "assistant": "flow-assistant.cjs", "oneway": "flow-oneway.cjs", "weekend": "flow-weekend.cjs", "quality": "flow-quality.cjs"}
# Flows of one group share a running copy; every group starts on a new database. A flow that moves the clock comes last in its group.
GROUPS = {"cơ bản": ("core", "account", "pages", "fleet", "office", "customer", "assistant", "weekend", "oneway"), "có cọc và ảnh xe": ("deposit", "swap", "refuse", "late"), "có cọc, khách không đến": ("noshow",), "chất lượng": ("quality",)}
STOPPED = "bị dừng giữa chừng"
# The database itself refuses to remove a branch that is in use; the driver logs that although Admin gets a normal refusal.
EXPECTED = re.compile(r"SqlExceptionHelper.*FOREIGN KEY.*REFERENCES public\.branches\(id\)")
FULL = {"DEPOSIT_ENABLED": "true", "DEPOSIT_METHOD": "DEMO_QR_MANUAL", "CONDITION_PHOTOS_REQUIRED": "true"}
# Only what programs need to start. Anything else (DB_URL, API keys, mail passwords) must not reach the test copy.
KEEP = {"PATH", "PATHEXT", "SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "COMSPEC", "TEMP", "TMP", "HOME", "USERPROFILE",
        "HOMEDRIVE", "HOMEPATH", "LOCALAPPDATA", "APPDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMDATA", "LANG"}


def clean_env(source, **extra):
    env = {k: v for k, v in source.items() if k.upper() in KEEP}
    env.update({k: str(v) for k, v in extra.items()})
    return env


def groups_for(flow):
    """Which copies to start, and which flows to run on each."""
    return {name: [f for f in flows if flow in ("all", f)] for name, flows in GROUPS.items() if flow == "all" or flow in flows}


def backend_env(source, run_dir, password, full=False):
    """Everything the test copy depends on is written here; provider keys are absent and AI falls back to local rules."""
    env = clean_env(
        source, PORT=API_PORT, FRONTEND_ORIGIN=WEB, VERIFY_CLOCK=run_dir / "clock",
        DB_URL=f"jdbc:h2:file:{(run_dir / 'db').as_posix()};MODE=MySQL;DATABASE_TO_LOWER=TRUE;AUTO_SERVER=TRUE",
        DB_USER="sa", DB_PASSWORD="", SEED_ENABLED="true", SEED_PASSWORD=password,
        JWT_SECRET=secrets.token_hex(32), EMAIL_OTP_SECRET=secrets.token_hex(32), MAIL_MODE="dev-log",
        BOOKING_MAIL_ENABLED="true", BOOKING_MAIL_MS=1000,
        AI_CHAT_PROVIDER="none", AI_CRITERIA_PROVIDER="none", AI_ITINERARY_EXPLANATION="template", AI_ROUTING_ENABLED="true",
        CONTRACT_ACCEPTANCE_ENABLED="true", RENTAL_BALANCE_ENABLED="true", RETURN_POLICY_ENABLED="true",
        CONDITION_PHOTOS_REQUIRED="false",
        LICENSE_PHOTO_DIRECTORY=(run_dir / "photos").as_posix(), CONDITION_PHOTO_DIRECTORY=(run_dir / "photos").as_posix())
    return {**env, **FULL} if full else env


def busy_ports(ports=(API_PORT, WEB_PORT)):
    found = []
    for port in ports:
        with socket.socket() as s:
            s.settimeout(1)
            if s.connect_ex(("127.0.0.1", port)) == 0:
                found.append(port)
    return found


def java_home(source):
    """The shell's java may be another version; the project needs 21."""
    for candidate in (source.get("KDRIVE_JAVA_HOME"), source.get("JAVA_HOME"), "E:/Tools/Java/jdk-21.0.12.1+1"):
        release = Path(candidate) / "release" if candidate else None
        if release and release.is_file() and 'JAVA_VERSION="21' in release.read_text(encoding="utf-8", errors="replace"):
            return Path(candidate)
    raise SystemExit("Cần JDK 21: đặt KDRIVE_JAVA_HOME trỏ tới thư mục JDK 21.")


def playwright_dir(source):
    path = Path(source.get("KDRIVE_PLAYWRIGHT") or ROOT / ".runtime/phase5-rerun-20261004-1823/playwright/node_modules/playwright")
    if not (path / "package.json").is_file():
        raise SystemExit("Không thấy Playwright: đặt KDRIVE_PLAYWRIGHT trỏ tới thư mục node_modules/playwright.")
    return path


def h2_jar():
    jars = sorted((Path.home() / ".m2/repository/com/h2database/h2").glob("*/h2-*.jar"))
    if not jars:
        raise SystemExit("Không thấy thư viện H2 trong ~/.m2: chạy test backend một lần trước.")
    return jars[-1]


def step(name, command, log, **kw):
    print(f"- {name}...", flush=True)
    with open(log, "w", encoding="utf-8") as out:
        code = subprocess.run(command, stdout=out, stderr=subprocess.STDOUT, **kw).returncode
    if code:
        print("\n".join(Path(log).read_text(encoding="utf-8", errors="replace").splitlines()[-25:]))
        raise SystemExit(f"HỎNG: {name} (mã {code}). Xem {log}")


def refuse_when_in_use(jar):
    """Packaging over the jar of a running site breaks that site half way, so check before touching it."""
    probe = jar.with_name(jar.name + ".dang-kiem")
    try:
        jar.rename(probe)
        probe.rename(jar)
    except FileNotFoundError:
        return
    except PermissionError:
        raise SystemExit(f"Website đang chạy bằng {jar.name}: tắt website rồi chạy lại, hoặc dùng --skip-build nếu chưa sửa gì từ lần dựng trước.") from None


def build(java, run_dir):
    for jar in (ROOT / "backend/target").glob("kdrive-*.jar"):
        refuse_when_in_use(jar)
    env = clean_env(os.environ, JAVA_HOME=java)
    wrapper = ROOT / "backend" / ("mvnw.cmd" if os.name == "nt" else "mvnw")
    step("Biên dịch backend", [str(wrapper), "-o", "-q", "-Dmaven.test.skip=true", "package"], run_dir / "build-backend.log", cwd=ROOT / "backend", env=env)
    step("Đóng gói giao diện", ["node", "node_modules/vite/bin/vite.js", "build", "--outDir", str(HOME / "dist"), "--emptyOutDir"],
         run_dir / "build-frontend.log", cwd=ROOT / "frontend", env=clean_env(os.environ, VITE_DATA_MODE="api", VITE_API_BASE_URL="/api/v1"))
    jars = list((ROOT / "backend/target").glob("kdrive-*.jar"))
    if len(jars) != 1:
        raise SystemExit(f"Cần đúng một file jar trong backend/target, thấy {len(jars)}.")
    app = HOME / "app"
    if app.exists():
        shutil.rmtree(app)
    with zipfile.ZipFile(jars[0]) as z:
        z.extractall(app, [n for n in z.namelist() if n.startswith("BOOT-INF/")])
    # Only this copy gets a clock that a flow can move forward; the product's jar never contains it.
    step("Thêm đồng hồ thử", [str(java / "bin" / ("javac.exe" if os.name == "nt" else "javac")), "-encoding", "UTF-8", "-d", str(app / "BOOT-INF/classes"),
                              "-cp", str(app / "BOOT-INF/lib/*"), str(ROOT / "scripts/verify/VerifyClock.java")], run_dir / "build-clock.log", env=env)


def verify_sample_customer(javaexe, h2, env, run_dir):
    """Booking mails only go to proven addresses; the sample customer never typed a code."""
    step("Xác thực email khách mẫu", [javaexe, "-cp", str(h2), "org.h2.tools.Shell", "-url", env["DB_URL"], "-user", "sa", "-password", "",
                                      "-sql", "update users set email_verified_at=current_timestamp where id='demo-user'"], run_dir / "verify-customer.log")


def wait_ready(processes, seconds=90):
    waiting = [f"{API}/api/v1/branches", WEB]
    deadline = time.monotonic() + seconds
    while waiting:
        for name, process in processes:
            if process.poll() is not None:
                raise SystemExit(f"HỎNG: {name} tự tắt khi khởi động.")
        if time.monotonic() > deadline:
            raise SystemExit(f"HỎNG: chưa sẵn sàng sau {seconds} giây: {waiting[0]}")
        try:
            with urllib.request.urlopen(waiting[0], timeout=2):
                waiting.pop(0)
        except OSError:
            time.sleep(0.5)


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--flow", choices=[*FLOWS, "all"], default="all")
    parser.add_argument("--serve", action="store_true")
    parser.add_argument("--stop", action="store_true")
    parser.add_argument("--skip-build", action="store_true")
    args = parser.parse_args()
    stop = HOME / "stop"
    if args.stop:
        if not busy_ports():
            print("Không có bản nào đang chạy.")
            return 0
        stop.touch()
        for _ in range(40):
            if not stop.exists() and not busy_ports():
                print("Đã tắt.")
                return 0
            time.sleep(0.5)
        stop.unlink(missing_ok=True)
        raise SystemExit("Chưa tắt được: chương trình đang giữ cổng không phải do run.py --serve bật.")
    if busy := busy_ports():
        raise SystemExit(f"Cổng {busy} đang có chương trình khác dùng; không tự tắt. Tắt nó rồi chạy lại.")
    java, playwright, h2 = java_home(os.environ), playwright_dir(os.environ), h2_jar()
    run_dir = HOME / datetime.now().strftime("%Y%m%d-%H%M%S")
    run_dir.mkdir(parents=True)
    stop.unlink(missing_ok=True)
    if not args.skip_build:
        build(java, run_dir)
    elif not (HOME / "app/BOOT-INF/classes").is_dir() or not (HOME / "dist/index.html").is_file():
        raise SystemExit("Chưa có bản dựng trước đó; chạy lại không kèm --skip-build.")
    failed = []
    for number, (group, flows) in enumerate(groups_for("core" if args.serve and args.flow == "all" else args.flow).items(), 1):
        part = run_dir / str(number)
        part.mkdir()
        print(f"\n=== Bản {group}", flush=True)
        failed += run_group(args, part, java, playwright, h2, flows, full=group.startswith("có cọc"))
        if STOPPED in failed:
            break
    if not args.serve and args.flow == "all" and STOPPED not in failed:
        if not coverage.show(run_dir):
            failed.append("độ phủ")
    if not args.serve:
        print(f"\n{'HỎNG: ' + ', '.join(failed) if failed else 'ĐẠT'} · ảnh và nhật ký: {run_dir}")
    return 1 if failed else 0


def run_group(args, run_dir, java, playwright, h2, flows, full):
    """Start one copy, run its flows (or wait for --stop), stop it. Returns what failed."""
    stop = HOME / "stop"
    password = f"Verify-{secrets.token_hex(8)}1!"
    env = backend_env(os.environ, run_dir, password, full)
    javaexe = str(java / "bin" / ("java.exe" if os.name == "nt" else "java"))
    classpath = os.pathsep.join([str(HOME / "app/BOOT-INF/classes"), str(HOME / "app/BOOT-INF/lib/*"), str(h2)])
    processes, failed = [], []
    with open(run_dir / "backend.log", "wb") as api_log, open(run_dir / "web.log", "wb") as web_log:
        try:
            print("- Bật ứng dụng trên dữ liệu tạm...", flush=True)
            # UTC keeps H2 timestamps equal to what the backend writes.
            processes.append(("backend", subprocess.Popen([javaexe, "-Duser.timezone=UTC", "-Dfile.encoding=UTF-8", "-Dstdout.encoding=UTF-8", "-cp", classpath, "com.carrental.KDriveApplication"],
                                                          cwd=run_dir, env=env, stdout=api_log, stderr=subprocess.STDOUT)))
            processes.append(("giao diện", subprocess.Popen(
                ["node", "node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", str(WEB_PORT), "--strictPort", "--outDir", str(HOME / "dist")],
                cwd=ROOT / "frontend", env=clean_env(os.environ, VITE_PROXY_TARGET=API), stdout=web_log, stderr=subprocess.STDOUT)))
            wait_ready(processes)
            verify_sample_customer(javaexe, h2, env, run_dir)
            print(f"SẴN SÀNG: {WEB}", flush=True)
            if args.serve:
                (run_dir / "accounts.txt").write_text(
                    "user@example.test (khách)\nstaff.dn@example.test (nhân viên Đà Nẵng)\nstaff.hn@example.test (nhân viên Hà Nội)\nadmin@example.test (quản trị)\n"
                    f"Mật khẩu chung, chỉ dùng cho bản tạm này: {password}\n", encoding="utf-8")
                print(f"Tài khoản mẫu: {run_dir / 'accounts.txt'}\nTắt: python scripts/verify/run.py --stop", flush=True)
                while not stop.exists():
                    if any(p.poll() is not None for _, p in processes):
                        failed.append("ứng dụng tự tắt")
                        break
                    time.sleep(0.5)
            else:
                flow_env = clean_env(os.environ, VERIFY_WEB=WEB, VERIFY_API=f"{API}/api/v1", VERIFY_PASSWORD=password,
                                     VERIFY_OUT=run_dir, VERIFY_PLAYWRIGHT=playwright, VERIFY_CLOCK=run_dir / "clock",
                                     VERIFY_SQL=json.dumps([javaexe, "-cp", str(h2), "org.h2.tools.Shell", "-url", env["DB_URL"], "-user", "sa", "-password", "", "-sql"]))
                for name in flows:
                    print(f"\n== Luồng {name}", flush=True)
                    if subprocess.run(["node", str(ROOT / "scripts/verify" / FLOWS[name])], env=flow_env, timeout=240).returncode:
                        failed.append(name)
        except KeyboardInterrupt:
            print("Đang tắt...")
            if not args.serve:  # the normal way to end --serve
                failed.append(STOPPED)
        except subprocess.TimeoutExpired:
            failed.append("quá 240 giây")
        finally:
            # Read before stopping: a scheduled job caught by the shutdown logs that its database is closed.
            if not args.serve:
                log = (run_dir / "backend.log").read_text(encoding="utf-8", errors="replace")
                errors = [l for l in log.splitlines() if " ERROR " in l and not EXPECTED.search(l)]
                if errors:
                    failed.append("backend ghi lỗi")
                    print("\n".join(errors[:5]))
            for _, process in reversed(processes):
                process.terminate()
            for _, process in processes:
                try:
                    process.wait(20)
                except subprocess.TimeoutExpired:
                    process.kill()
            stop.unlink(missing_ok=True)
    return failed


if __name__ == "__main__":
    raise SystemExit(main())
