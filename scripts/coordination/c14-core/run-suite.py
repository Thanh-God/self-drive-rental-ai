"""TS1 suite runner: run a manifest profile step by step and write one summary.

Steps run in order: H2 Maven tests, frontend checks, native MySQL suites (run-mysql.py) and
browser proofs (run-browser.py) on the pinned pool fixture. A profile passes only when every
expected step ran and passed; a failed child, a missing report, an unapproved skip or a step
that never ran makes the profile fail. Private values are never printed: child output goes to
per-step logs inside the new evidence directory.

TS1-F: live steps (live: qwen | routing) run only with --live and only against services that are
already up (the runner never starts Ollama or other containers; the routing runner starts its own
registered OSRM fixture). Without --live they are NOT RUN, so the profile is not PASS. The source
fingerprint is taken before the run and checked before every step and at the end; a change blocks
the remaining steps and fails the profile.
"""
import argparse, hashlib, importlib.util, json, os, shutil, socket, subprocess, sys, time
import xml.etree.ElementTree as ET
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
MANIFEST = HERE / 'suite-manifest.json'
JAVA_HOME = Path(os.environ.get('KDRIVE_JDK21', 'E:/Tools/Java/jdk-21.0.12.1+1'))
KINDS = {'maven-test', 'maven-verify', 'frontend', 'native', 'browser', 'routing'}
LIVE = {'qwen', 'routing'}
# Suites run-mysql.py accepts only with --routing-mode (ROUTING_SUITES there).
ROUTING_NATIVE = ('LocationRouteHttpServerTest', 'ItineraryLivePreviewIT')
OLLAMA = ('127.0.0.1', 11434)
OSRM_REGISTRY = REPO / '.runtime/docker-fixtures/osrm.json'
# Maven report folders the runner clears before a Maven step and reads after it.
REPORT_DIRS = [REPO / 'backend/target/surefire-reports', REPO / 'backend/target/failsafe-reports']
# Inputs whose change during a run would make the evidence describe a different source.
SOURCE_ROOTS = ['backend/src', 'backend/pom.xml', 'backend/.mvn', 'frontend/src', 'frontend/public', 'frontend/index.html', 'frontend/package.json',
                'frontend/package-lock.json', 'frontend/vite.config.js', 'frontend/eslint.config.js', 'frontend/jsconfig.json', 'scripts']
# Data mode each frontend command runs with; pinned so a VITE_DATA_MODE left in the shell cannot turn the API build into demo.
FRONTEND_MODES = {'test': 'api', 'lint': 'api', 'build': 'api', 'build-demo': 'demo'}
FRONTEND = {'test': ['npm', 'test'], 'lint': ['npm', 'run', 'lint'], 'build': ['npm', 'run', 'build'], 'build-demo': ['npm', 'run', 'build']}
# --itinerary is left out on purpose: that proof needs the OSRM the routing runner starts (kind 'routing').
BROWSER_FLAGS = {'--synthetic-deposit', '--qr-manual', '--return-policy', '--ai-chat', '--rental-balance'}
PORTS = [33676, 8300, 5300]
SCRUB = ('DB_URL', 'DB_USER', 'DB_PASSWORD', 'MAIL_MODE', 'EMAIL_OTP_SECRET', 'KDRIVE_TEST_DB_URL')
FLAGS = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
DEFAULT_TIMEOUT = 3600
MYSQL_REGISTRY = REPO / '.runtime/docker-fixtures/mysql-core.json'


def load_mysql_runner():
    spec = importlib.util.spec_from_file_location('c14_run_mysql', HERE / 'run-mysql.py')
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def validate_manifest(manifest, profile, suites, live_suites=None):
    """Return the steps of a profile, refusing anything the runners would not accept."""
    if live_suites is None:
        live_suites = load_mysql_runner().LIVE_QWEN_SUITES
    assert manifest.get('version') == 1, 'Unknown manifest version'
    assert profile in manifest['profiles'], f'Unknown profile {profile}'
    steps = manifest['profiles'][profile]['steps']
    ids = [s['id'] for s in steps]
    assert steps and len(ids) == len(set(ids)), 'Profile needs unique step ids'
    seen = {}
    for s in steps:
        assert s['kind'] in KINDS, f"Unknown step kind {s['kind']}"
        if s['kind'] == 'maven-test':
            assert s.get('tests') and all(t.replace('#', '').replace('*', '').isidentifier() for t in s['tests']), 'maven-test needs test class names'
        if s['kind'] == 'frontend':
            assert s.get('commands') and set(s['commands']) <= set(FRONTEND), 'Unknown frontend command'
        assert s.get('live') in (None, *LIVE), 'Unknown live requirement'
        assert isinstance(s.get('timeoutSeconds', DEFAULT_TIMEOUT), int) and 60 <= s.get('timeoutSeconds', DEFAULT_TIMEOUT) <= 14400, 'timeoutSeconds 60..14400'
        if s['kind'] == 'native':
            assert s.get('suites') and set(s['suites']) <= set(suites), 'Native suite not registered in run-mysql.py'
            # run-mysql.py runs routing suites only with --routing-mode, which only the routing runner passes.
            assert not set(s['suites']) & set(ROUTING_NATIVE), 'Routing suites run through a routing step, not a native step'
            uses_live = bool(set(s['suites']) & set(live_suites))
            assert uses_live == (s.get('live') == 'qwen'), 'Live Qwen suites need live: qwen, and only they may declare it'
        if s['kind'] == 'browser':
            script = (REPO / s['script']).resolve()
            assert script.is_relative_to(REPO / 'scripts') and script.suffix == '.cjs' and script.is_file(), 'Browser proof must be a repository script'
            assert set(s.get('flags', [])) <= BROWSER_FLAGS, 'Unknown browser flag'
            assert seen.get(s.get('needs')) == 'native', 'Browser step needs an earlier native step'
            assert ('--ai-chat' in s.get('flags', [])) == (s.get('live') == 'qwen'), 'AI chat proof needs live: qwen, and only it may declare it'
        if s['kind'] == 'routing':
            assert s.get('live') == 'routing', 'Routing step needs live: routing'
            assert seen.get(s.get('needs')) == 'native', 'Routing step needs an earlier native step'
            assert s.get('itineraryScope') in (None, 'all', 'no-qwen'), 'Unknown itinerary scope'
            if s.get('script'):
                script = (REPO / s['script']).resolve()
                assert script.is_relative_to(REPO / 'scripts') and script.suffix == '.cjs' and script.is_file(), 'Routing browser proof must be a repository script'
        elif s.get('live') == 'routing':
            raise AssertionError('Only routing steps may declare live: routing')
        for key in ('allowSkipped',):
            assert isinstance(s.get(key, []), list), f'{key} must list test methods'
        seen[s['id']] = s['kind']
    skip_coverage(steps)
    return steps


def skip_coverage(steps):
    """TS1 F-G05: a method a verify step may skip (it needs MySQL, OSRM or an opt-in) is either run by a native step of
    the same profile or listed in notRunInProfile with its reason; a skip is never silently uncovered."""
    native = {suite for s in steps if s['kind'] == 'native' for suite in s['suites']}
    for s in steps:
        if s['kind'] != 'maven-verify':
            continue
        reasons = s.get('notRunInProfile', {})
        assert isinstance(reasons, dict) and all(isinstance(r, str) and r.strip() for r in reasons.values()), 'notRunInProfile maps a method to its reason'
        assert set(reasons) <= set(s.get('allowSkipped', [])), 'notRunInProfile lists only allowed skips'
        for method in s.get('allowSkipped', []):
            simple = method.split('#')[0].rsplit('.', 1)[-1]
            ran = simple in native
            assert ran != (method in reasons), f'{method}: ' + ('runs natively here, drop its notRunInProfile reason' if ran else 'not run by any native step of this profile and has no notRunInProfile reason')


def surefire_counts(report_dir, classes=None):
    """Sum tests/failures/errors/skipped and list skipped methods from surefire XML."""
    total = {'tests': 0, 'failures': 0, 'errors': 0, 'skipped': 0, 'skippedMethods': [], 'reports': 0}
    for f in sorted(Path(report_dir).glob('TEST-*.xml')):
        root = ET.parse(f).getroot()
        if classes and not any(root.get('name', '').endswith('.' + c.split('#')[0]) for c in classes):
            continue
        total['reports'] += 1
        for k in ('tests', 'failures', 'errors', 'skipped'):
            total[k] += int(root.get(k, 0))
        for case in root.iter('testcase'):
            if case.find('skipped') is not None:
                total['skippedMethods'].append(case.get('classname', '') + '#' + case.get('name', ''))
    return total


def judge(step, exit_code, counts=None, artifacts=None):
    """PASS only when the child succeeded and left the evidence the step promises."""
    if exit_code is None:
        return 'NOT RUN', 'not executed'
    if exit_code != 0:
        return 'FAIL', f'exit {exit_code}'
    if step['kind'] in ('maven-test', 'maven-verify', 'native'):
        if not counts or counts['reports'] == 0 or counts['tests'] == 0:
            return 'FAIL', 'no test report'
        if counts['failures'] or counts['errors']:
            return 'FAIL', 'failures or errors in report'
        extra = sorted(set(counts['skippedMethods']) - set(step.get('allowSkipped', [])))
        if extra:
            return 'FAIL', 'skipped without approval: ' + ', '.join(extra[:5])
    if step['kind'] == 'browser':
        checks = (artifacts or {}).get('assertions') or []
        if not checks:
            return 'FAIL', 'no browser assertions'
        # The proof asserts as it goes; the summary re-checks the record so a broken proof or report cannot pass.
        wrong = [c.get('name', '?') if isinstance(c, dict) else '?' for c in checks
                 if not isinstance(c, dict) or 'actual' not in c or 'expected' not in c or c['actual'] != c['expected']]
        if wrong:
            return 'FAIL', 'assertion record not actual == expected: ' + ', '.join(map(str, wrong[:3]))
        cleanup = (artifacts or {}).get('cleanup')
        if not cleanup:
            return 'FAIL', 'no cleanup record'
        if cleanup.get('ownedProcessesStopped') is not True or cleanup.get('fixtureStopped') is not True:
            return 'FAIL', 'cleanup record shows a process or the fixture still running'
    return 'PASS', ''


def source_fingerprint(repo=None):
    """sha256 over the relative path and bytes of every file under SOURCE_ROOTS, and the git HEAD; runs compare both (same_source)."""
    repo = Path(repo or REPO)
    digest, count = hashlib.sha256(), 0
    for root in SOURCE_ROOTS:
        base = repo / root
        if base.is_file():
            files = [base]
        elif base.is_dir():
            files = sorted(x for x in base.rglob('*') if x.is_file() and '__pycache__' not in x.parts)
        else:
            files = []
        for f in files:
            digest.update(f.relative_to(repo).as_posix().encode() + b'\0' + f.read_bytes() + b'\0')
            count += 1
    head = subprocess.run(['git', '-C', str(repo), 'rev-parse', 'HEAD'], capture_output=True, text=True, creationflags=FLAGS).stdout.strip()
    return {'head': head, 'sha256': digest.hexdigest(), 'files': count}


def same_source(now, before):
    """A run describes one source: the same file bytes and the same HEAD."""
    return now['sha256'] == before['sha256'] and now['head'] == before['head']


def live_gate(step, opts):
    """None when the step may run; otherwise its NOT RUN or BLOCKED result. Only checks, never starts a service."""
    need = step.get('live')
    if not need:
        return None
    if not opts.get('live'):
        return {'status': 'NOT RUN', 'reason': f'live {need} step needs --live (open decision: live AI/routing)'}
    # Only live Qwen steps need Ollama; itinerary search runs in the backend.
    if need == 'qwen':
        with socket.socket() as sock:
            sock.settimeout(2)
            if sock.connect_ex(OLLAMA) != 0:
                return {'status': 'BLOCKED', 'reason': 'Ollama is not running on 127.0.0.1:11434 (the runner never starts it)'}
    if need == 'routing':
        graph, graph_manifest = opts.get('graph_dir'), opts.get('graph_manifest')
        if not (graph and graph_manifest and Path(graph).is_dir() and Path(graph_manifest).is_file()):
            return {'status': 'BLOCKED', 'reason': 'routing needs --graph-dir and --graph-manifest of the registered graph'}
        if not all(Path(x).resolve().is_relative_to(REPO / '.runtime') for x in (graph, graph_manifest)):
            return {'status': 'BLOCKED', 'reason': 'routing graph must be under .runtime'}
        if not OSRM_REGISTRY.is_file():
            return {'status': 'BLOCKED', 'reason': 'OSRM registry missing; a new fixture is never created automatically'}
    return None


def summarize(profile, steps, results):
    rows = []
    for s in steps:
        r = results.get(s['id'], {'status': 'NOT RUN', 'reason': 'not executed'})
        rows.append({'id': s['id'], 'kind': s['kind'], **r})
    ok = bool(rows) and all(r['status'] == 'PASS' for r in rows)
    return {'profile': profile, 'status': 'PASS' if ok else 'FAIL', 'expected': len(steps),
            'executed': sum(r['status'] not in ('NOT RUN', 'BLOCKED') for r in rows),
            'missing': [r['id'] for r in rows if r['status'] in ('NOT RUN', 'BLOCKED')], 'steps': rows}


def write_summary(out, summary):
    (out / 'SUMMARY.json').write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding='utf-8')
    src = summary.get('source') or {}
    changed = 'CHANGED during the run' if summary.get('sourceChanged') else 'unchanged'
    lines = [f"# Suite {summary['profile']}: {summary['status']}", '',
             f"Expected {summary['expected']}, executed {summary['executed']}, missing {', '.join(summary['missing']) or 'none'}.", '',
             f"Source: HEAD {src.get('head', '?')[:12]}, fingerprint {src.get('sha256', '?')[:16]} over {src.get('files', '?')} files; {changed}. "
             f"Live opt-in: {'yes' if summary.get('live') else 'no'}.", '',
             '| Step | Kind | Status | Seconds | Tests | Reason | Evidence |', '|---|---|---|---|---|---|---|']
    for r in summary['steps']:
        c = r.get('counts') or {}
        tests = f"{c.get('tests', '')}/{c.get('failures', '')}/{c.get('errors', '')}/{c.get('skipped', '')}" if c else (str(r.get('assertions', '')) if 'assertions' in r else '')
        lines.append(f"| {r['id']} | {r['kind']} | {r['status']} | {r.get('seconds', '')} | {tests} | {r.get('reason', '')} | {r.get('evidence', '')} |")
    lines.append('')
    lines.append('Tests column: run/failures/errors/skipped for Maven and native steps, assertion count for browser steps.')
    lines.append('Status: PASS ran and left its evidence; FAIL ran and failed; BLOCKED could not run (dependency, service or source change); '
                 'NOT RUN not attempted (live step without --live). Only PASS counts; no skip status is accepted.')
    (out / 'SUMMARY.md').write_text('\n'.join(lines) + '\n', encoding='utf-8')


def preflight(out, steps, historical):
    assert out.is_relative_to(REPO / '.runtime') and not out.exists(), 'Evidence must be a new directory under .runtime'
    assert (JAVA_HOME / 'bin').is_dir(), 'JDK 21 not found (set KDRIVE_JDK21)'
    if any(s['kind'] in ('native', 'browser', 'routing') for s in steps):
        assert historical and historical.is_dir() and historical.resolve().is_relative_to(REPO / '.runtime'), 'Native steps need --historical-migration under .runtime'
        assert (REPO / '.runtime/docker-fixtures/mysql-core.json').is_file(), 'MySQL pool registry missing'
        subprocess.run(['docker', 'version', '--format', '{{.Server.Version}}'], check=True, capture_output=True, creationflags=FLAGS, timeout=60)
        for port in PORTS:
            with socket.socket() as sock:
                sock.bind(('127.0.0.1', port))


def child_env():
    env = os.environ.copy()
    for key in SCRUB:
        env.pop(key, None)
    env['JAVA_HOME'] = str(JAVA_HOME)
    return env


def report_counts_of(folders, classes=None):
    """Surefire counts summed over the given report folders."""
    total = {'tests': 0, 'failures': 0, 'errors': 0, 'skipped': 0, 'skippedMethods': [], 'reports': 0}
    for folder in folders:
        c = surefire_counts(folder, classes)
        for k in ('tests', 'failures', 'errors', 'skipped', 'reports'):
            total[k] += c[k]
        total['skippedMethods'] += c['skippedMethods']
    return total


def report_counts(directory):
    """Surefire counts summed over every folder under directory that holds TEST-*.xml."""
    return report_counts_of(sorted({x.parent for x in Path(directory).rglob('TEST-*.xml')}))


def call(cmd, cwd, log, env=None, timeout=DEFAULT_TIMEOUT):
    # Wrappers are passed by absolute path: cmd.exe may not search the working directory.
    # TS1-G: on timeout the whole process tree is killed; subprocess.run killed only the direct child and left
    # Maven and the surefire JVM running.
    start = time.monotonic()
    with open(log, 'wb') as handle:
        proc = subprocess.Popen(cmd, cwd=cwd, env=env or child_env(), stdout=handle, stderr=subprocess.STDOUT, creationflags=FLAGS)
        try:
            code = proc.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            record = kill_tree(proc)
            kill_record(log).write_text(json.dumps(record, indent=2), encoding='utf-8')
            code = 124
    return code, round(time.monotonic() - start, 1)


def kill_record(log):
    return Path(log).with_name(Path(log).name + '.kill.json')


def process_table():
    """pid -> parent pid of every running process; None when the table cannot be read."""
    try:
        r = subprocess.run(['powershell', '-NoProfile', '-Command',
                            'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId | ConvertTo-Json -Compress'],
                           capture_output=True, text=True, creationflags=FLAGS, timeout=60)
        rows = json.loads(r.stdout) if r.returncode == 0 and r.stdout.strip() else None
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return None
    if rows is None:
        return None
    rows = rows if isinstance(rows, list) else [rows]
    return {row['ProcessId']: row['ParentProcessId'] for row in rows}


def descendants(pid, table):
    found, todo = [], [pid]
    while todo:
        parent = todo.pop()
        children = [c for c, pp in table.items() if pp == parent and c not in found and c != pid]
        found += children
        todo += children
    return found


def terminate(pid):
    """TerminateProcess through os.kill: the fallback when taskkill is refused. False when the process cannot be ended."""
    try:
        os.kill(pid, 15)
        return True
    except OSError:
        return False


def kill_tree(proc):
    """TS1-G F-G10: kill the tree and read back the result; 'killed' is true only when every process of the tree that was
    listed before the kill is gone afterwards. A failed listing or a survivor is recorded, never reported as killed."""
    before = process_table()
    tree = None if before is None else [proc.pid, *descendants(proc.pid, before)]
    r = subprocess.run(['taskkill', '/T', '/F', '/PID', str(proc.pid)], capture_output=True, text=True, creationflags=FLAGS)
    try:
        proc.wait(timeout=60)
    except subprocess.TimeoutExpired:
        proc.kill()  # TerminateProcess; needs no taskkill
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            pass
    after = process_table() if tree is not None else None
    survivors = None if after is None else [pid for pid in tree if pid in after]
    for pid in survivors or []:  # children re-parented before taskkill reached them
        if subprocess.run(['taskkill', '/F', '/PID', str(pid)], capture_output=True, creationflags=FLAGS).returncode:
            terminate(pid)
    if survivors:
        after = process_table()
        survivors = None if after is None else [pid for pid in tree if pid in after]
    return {'taskkillExit': r.returncode, 'taskkillStderr': (r.stderr or '').strip()[:500], 'tree': tree,
            'remaining': survivors, 'killed': tree is not None and survivors == []}


def fixture_running(name):
    r = subprocess.run(['docker', 'inspect', '--format', '{{.State.Running}}', name], capture_output=True, text=True, creationflags=FLAGS)
    return r.returncode == 0 and r.stdout.strip() == 'true'


def guarded(step, out, log, run):
    """Runs a step that may start the pool fixture. A killed runner cannot reach its own cleanup, so after a timeout the
    suite stops the registered fixture only when it was not running before this step started (the step owned it)."""
    name = json.loads(MYSQL_REGISTRY.read_text(encoding='utf-8-sig'))['name'] if MYSQL_REGISTRY.is_file() else None
    before = fixture_running(name) if name else True
    code, seconds = run()
    if code == 124:
        stopped = None
        if name and not before and fixture_running(name):
            subprocess.run(['docker', 'stop', name], capture_output=True, creationflags=FLAGS, timeout=120)
            stopped = not fixture_running(name)
        kill = json.loads(kill_record(log).read_text(encoding='utf-8')) if kill_record(log).is_file() else None
        (out / f"{step['id']}-timeout-cleanup.json").write_text(json.dumps(
            {'timeoutSeconds': step_timeout(step), 'processTreeKilled': bool(kill and kill.get('killed')), 'kill': kill,
             'fixture': name, 'runningBefore': before, 'fixtureStoppedBySuite': stopped}, indent=2), encoding='utf-8')
    return code, seconds


def step_timeout(step):
    return step.get('timeoutSeconds', DEFAULT_TIMEOUT)


def prepare_copy(out, historical):
    """Byte copy of the backend sources, the tracked scripts/ai inputs and the historical migrations, then a JAR."""
    copy = out / 'backend-copy'
    copy.mkdir(parents=True)
    for name in ('src', '.mvn'):
        shutil.copytree(REPO / 'backend' / name, copy / name)
    for name in ('pom.xml', 'mvnw', 'mvnw.cmd'):
        shutil.copy2(REPO / 'backend' / name, copy / name)
    tracked = subprocess.run(['git', '-C', str(REPO), 'ls-files', 'scripts/ai'], check=True, capture_output=True, text=True, creationflags=FLAGS).stdout.split()
    for rel in tracked:
        target = out / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(REPO / rel, target)
    shutil.copytree(historical, out / 'historical-migration')
    code, seconds = call(['cmd', '/c', str(copy / 'mvnw.cmd'), '-o', '-B', '-ntp', '-DskipTests', 'package'], copy, out / 'copy-package.log')
    return copy, code, seconds


def run_step(s, out, ctx):
    log = out / f"{s['id']}.log"
    if s['kind'] in ('maven-test', 'maven-verify'):
        for reports in REPORT_DIRS:
            if reports.exists():
                shutil.rmtree(reports)
        cmd = ['cmd', '/c', str(REPO / 'backend' / 'mvnw.cmd'), '-o', '-B', '-ntp']
        cmd += ['verify'] if s['kind'] == 'maven-verify' else ['-Dtest=' + ','.join(s['tests']), '-Dsurefire.failIfNoSpecifiedTests=false', 'test']
        code, seconds = call(cmd, REPO / 'backend', log, None, step_timeout(s))
        # verify also counts integration-test (failsafe) reports when the build produces them.
        counts = report_counts_of([d for d in REPORT_DIRS if d.exists()], None if s['kind'] == 'maven-verify' else s['tests'])
        for reports in REPORT_DIRS:
            if reports.exists():
                shutil.copytree(reports, out / (s['id'] + '-' + reports.name))
        status, reason = judge(s, code, counts)
        return {'status': status, 'reason': reason, 'seconds': seconds, 'counts': counts, 'evidence': log.name}
    if s['kind'] == 'frontend':
        total, results = 0.0, []
        modes = {c: FRONTEND_MODES[c] for c in s['commands']}
        (out / f"{s['id']}-modes.json").write_text(json.dumps(modes, indent=2), encoding='utf-8')
        for c in s['commands']:
            env = child_env()
            env['VITE_DATA_MODE'] = modes[c]
            code, seconds = call(['cmd', '/c', *FRONTEND[c]], REPO / 'frontend', out / f"{s['id']}-{c}.log", env)
            total += seconds
            results.append(code)
            if code:
                return {'status': 'FAIL', 'reason': f'{c} exit {code}', 'seconds': round(total, 1), 'modes': modes, 'evidence': f"{s['id']}-{c}.log"}
        return {'status': 'PASS', 'reason': '', 'seconds': round(total, 1), 'modes': modes, 'evidence': f"{s['id']}-*.log"}
    if s['kind'] == 'native':
        if ctx.get('copy') is None:
            copy, code, seconds = prepare_copy(out, ctx['historical'])
            ctx['copy_seconds'] = seconds
            if code:
                return {'status': 'BLOCKED', 'reason': 'backend copy package failed', 'seconds': seconds, 'evidence': 'copy-package.log'}
            ctx['copy'] = copy
        native = out / s['id']
        env = child_env()
        if s.get('live') == 'qwen':
            env['KDRIVE_AI_LIVE_FLOW'] = 'true'
        code, seconds = guarded(s, out, log, lambda: call([sys.executable, '-X', 'utf8', str(HERE / 'run-mysql.py'), '--backend-root', str(ctx['copy']), '--evidence', str(native),
                                                      '--suites', *s['suites']], REPO, log, env, step_timeout(s)))
        counts = surefire_counts(native) if native.exists() else None
        result = json.loads((native / 'result.json').read_text()) if (native / 'result.json').exists() else {}
        status, reason = judge(s, code, counts)
        if status == 'PASS' and result.get('status') != 'PASS C14 native scoped':
            status, reason = 'FAIL', 'native result not PASS'
        return {'status': status, 'reason': reason, 'seconds': seconds, 'counts': counts, 'evidence': s['id']}
    if s['kind'] == 'browser':
        needed = ctx['results'].get(s['needs'], {})
        if needed.get('status') != 'PASS':
            return {'status': 'BLOCKED', 'reason': f"needs {s['needs']} PASS", 'evidence': ''}
        target = out / s['id']
        code, seconds = guarded(s, out, log, lambda: call([sys.executable, '-X', 'utf8', str(HERE / 'run-browser.py'), '--backend-root', str(ctx['copy']), '--backend-evidence',
                                                      str(out / s['needs']), '--evidence', str(target), '--browser-script', str(REPO / s['script']), *s.get('flags', [])],
                                                     REPO, log, None, step_timeout(s)))
        artifacts = {}
        if (target / 'browser-assertions.json').exists():
            artifacts['assertions'] = json.loads((target / 'browser-assertions.json').read_text(encoding='utf-8'))
        if (target / 'cleanup.json').exists():
            artifacts['cleanup'] = json.loads((target / 'cleanup.json').read_text())
        status, reason = judge(s, code, artifacts=artifacts)
        return {'status': status, 'reason': reason, 'seconds': seconds, 'assertions': len(artifacts.get('assertions') or []), 'evidence': s['id']}
    if s['kind'] == 'routing':
        needed = ctx['results'].get(s['needs'], {})
        if needed.get('status') != 'PASS':
            return {'status': 'BLOCKED', 'reason': f"needs {s['needs']} PASS", 'evidence': ''}
        target = out / s['id']
        env = child_env()
        cmd = [sys.executable, '-X', 'utf8', str(REPO / 'scripts/coordination/ai3/run-routing-proof.py'), '--backend-root', str(ctx['copy']), '--evidence', str(target),
               '--reuse-evidence', str(out / s['needs']), '--osrm-registry', str(OSRM_REGISTRY),
               '--graph-dir', str(Path(ctx['graph_dir']).resolve()), '--graph-manifest', str(Path(ctx['graph_manifest']).resolve())]
        if s.get('itineraryScope'):
            cmd += ['--itinerary-live', '--itinerary-scope', s['itineraryScope']]
        if s.get('script'):
            cmd += ['--browser-script', str(REPO / s['script'])]
        # G5: only the itinerary browser proof may carry a Gemini key file (explanation block in real Gemini wording).
        if ctx.get('gemini_key_env_file') and Path(s.get('script', '')).name == 'verify-itinerary.cjs':
            cmd += ['--gemini-key-env-file', str(Path(ctx['gemini_key_env_file']).resolve())]
        code, seconds = guarded(s, out, log, lambda: call(cmd, REPO, log, env, step_timeout(s)))
        counts = report_counts(target) if target.exists() else None
        status, reason = judge({**s, 'kind': 'native'}, code, counts)
        return {'status': status, 'reason': reason, 'seconds': seconds, 'counts': counts, 'evidence': s['id']}
    raise AssertionError(s['kind'])


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument('--profile', required=True)
    p.add_argument('--evidence', required=True)
    p.add_argument('--historical-migration')
    p.add_argument('--manifest', default=str(MANIFEST))
    p.add_argument('--dry-run', action='store_true')
    p.add_argument('--live', action='store_true', help='Run live Qwen/routing steps against services that are already up')
    p.add_argument('--graph-dir', help='Registered regional OSRM graph directory (routing steps)')
    p.add_argument('--graph-manifest', help='Manifest of that graph (routing steps)')
    p.add_argument('--gemini-key-env-file', help='G5: env file with GEMINI_API_KEY, passed to the itinerary browser proof only')
    a = p.parse_args(argv)
    manifest = json.loads(Path(a.manifest).read_text(encoding='utf-8'))
    mysql = load_mysql_runner()
    steps = validate_manifest(manifest, a.profile, mysql.SUITES, mysql.LIVE_QWEN_SUITES)
    out = Path(a.evidence).resolve()
    if a.dry_run:
        for s in steps:
            live = f"(live: {s['live']})" if s.get('live') else ''
            print(s['id'], s['kind'], ' '.join(s.get('tests') or s.get('suites') or s.get('commands') or [s.get('script', '')]), live)
        return 0
    historical = Path(a.historical_migration).resolve() if a.historical_migration else None
    preflight(out, steps, historical)
    out.mkdir(parents=True)
    ctx = {'historical': historical, 'results': {}, 'copy': None, 'live': a.live, 'graph_dir': a.graph_dir, 'graph_manifest': a.graph_manifest,
           'gemini_key_env_file': a.gemini_key_env_file}
    source = source_fingerprint()
    changed = False
    started = time.monotonic()

    def snapshot():
        summary = summarize(a.profile, steps, ctx['results'])
        summary.update(source=source, live=a.live, sourceChanged=changed)
        if changed:
            summary['status'] = 'FAIL'
        return summary

    for s in steps:
        print(f"[{s['id']}] running", flush=True)
        if not changed and not same_source(source_fingerprint(), source):
            changed = True
        result = {'status': 'BLOCKED', 'reason': 'source changed during the run'} if changed else (live_gate(s, ctx) or run_step(s, out, ctx))
        ctx['results'][s['id']] = result
        print(f"[{s['id']}] {result['status']} {result.get('reason', '')}", flush=True)
        write_summary(out, snapshot())
    if not same_source(source_fingerprint(), source):
        changed = True
    summary = snapshot()
    summary['seconds'] = round(time.monotonic() - started, 1)
    summary['copySeconds'] = ctx.get('copy_seconds')
    write_summary(out, summary)
    print(f"Profile {a.profile}: {summary['status']}", flush=True)
    return 0 if summary['status'] == 'PASS' else 1


if __name__ == '__main__':
    sys.exit(main())
