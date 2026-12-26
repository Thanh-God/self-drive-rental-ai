"""Which endpoints did the browser flows really use? A page has to have called one, with a 2xx answer, for it to count.

    python scripts/verify/coverage.py .runtime/verify/<time>     read the calls of one run again

The list of endpoints is the one EndpointAuthorizationMatrixTest keeps equal to the running application.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MATRIX = ROOT / "backend/src/test/java/com/carrental/EndpointAuthorizationMatrixTest.java"
# Endpoints no flow can reach through a screen, each with the reason.
VNPAY = "chỉ dùng với cổng thử của VNPAY; bản kiểm chứng dùng chuyển khoản QR, có test máy chủ"
MAIL = "nút chỉ hiện khi gửi mail hỏng; bản kiểm chứng luôn gửi được, có test máy chủ"
UNUSED = "không màn hình nào gọi, chỉ có test máy chủ"
EXEMPT = {
    ("GET", "/health"): "dành cho giám sát; run.py chờ địa chỉ này khi bật ứng dụng",
    ("GET", "/payments/vnpay/ipn"): VNPAY,
    ("POST", "/bookings/{id}/deposit/session"): VNPAY,
    ("POST", "/admin/payments/{id}/reconcile"): VNPAY,
    ("POST", "/admin/refunds/{id}/process"): VNPAY,
    ("POST", "/admin/refunds/{id}/reconcile"): VNPAY,
    ("POST", "/incidents/{id}/resend-claim"): MAIL,
    ("POST", "/incidents/{id}/resend-notice"): MAIL,
    ("POST", "/admin/refunds/{id}/decide-manual"): "không màn hình nào gọi; chạy đúng hàm của /decide",
    ("GET", "/admin/locations/{id}"): UNUSED,
    ("GET", "/admin/ai/chat-gaps"): UNUSED,
    ("POST", "/ai/criteria/parse"): UNUSED,
    ("POST", "/ai/recommendations"): UNUSED,
}


def declared(source=None):
    """{(method, pattern)} of every endpoint of the application."""
    text = MATRIX.read_text(encoding="utf-8") if source is None else source
    return {(m, p) for m, p in re.findall(r'\br\("[^"]+",\s*"(GET|POST|PUT|PATCH|DELETE)",\s*"([^"]+)"', text)}


def called(folder):
    """{(method, path)} the pages of one run got a 2xx answer for."""
    found = set()
    for file in sorted(Path(folder).rglob("calls.jsonl")):
        for line in file.read_text(encoding="utf-8").splitlines():
            method, path, status = json.loads(line)
            if 200 <= status < 300:
                found.add((method, path))
    return found


def owner(method, path, endpoints):
    """The endpoint that answers a path; a fixed word wins from a {placeholder}, as in Spring."""
    fits = []
    for m, pattern in endpoints:
        words, parts = pattern.strip("/").split("/"), path.strip("/").split("/")
        if m != method or len(words) != len(parts):
            continue
        fixed = [not w.startswith("{") for w in words]
        if all(w == p if keep else re.fullmatch(w[1:-1].partition(":")[2] or ".+", p) for w, p, keep in zip(words, parts, fixed)):
            fits.append((fixed, (m, pattern)))
    return max(fits)[1] if fits else None


def report(folder, endpoints=None, exempt=None):
    """(used, missing, stale): stale are exemptions that are no longer needed or name nothing."""
    endpoints = declared() if endpoints is None else endpoints
    exempt = EXEMPT if exempt is None else exempt
    used = {owner(m, p, endpoints) for m, p in called(folder)} - {None}
    return used, sorted(endpoints - used - set(exempt), key=lambda e: (e[1], e[0])), sorted(e for e in exempt if e in used or e not in endpoints)


def show(folder):
    """Prints the table and returns whether nothing is missing."""
    used, missing, stale = report(folder)
    print(f"\n== Độ phủ: màn hình đã dùng {len(used)}/{len(declared())} API, miễn {len(EXEMPT)}, còn thiếu {len(missing)}")
    for method, pattern in missing:
        print(f"  thiếu {method:6} {pattern}")
    for method, pattern in stale:
        print(f"  dòng miễn thừa {method:6} {pattern}")
    return not missing and not stale


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    raise SystemExit(0 if show(sys.argv[1]) else 1)
