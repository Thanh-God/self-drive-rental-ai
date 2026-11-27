"""TS1 suite runner: run a manifest profile step by step and write one summary.

Steps run in order: H2 Maven tests, frontend checks, native MySQL suites (run-mysql.py) and
browser proofs (run-browser.py) on the pinned pool fixture. A profile passes only when every
expected step ran and passed; a failed child, a missing report, an unapproved skip or a step
that never ran makes the profile fail. Private values are never printed: child output goes to
per-step logs inside the new evidence directory.
"""
import argparse, importlib.util, json, os, shutil, socket, subprocess, sys, time
import xml.etree.ElementTree as ET
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
MANIFEST = HERE / 'suite-manifest.json'
JAVA_HOME = Path(os.environ.get('KDRIVE_JDK21', 'E:/Tools/Java/jdk-21.0.12.1+1'))
KINDS = {'maven-test', 'maven-verify', 'frontend', 'native', 'browser'}
FRONTEND = {'test': ['npm', 'test'], 'lint': ['npm', 'run', 'lint'], 'build': ['npm', 'run', 'build'], 'build-demo': ['npm', 'run', 'build']}
BROWSER_FLAGS = {'--synthetic-deposit', '--qr-manual', '--return-policy', '--ai-chat', '--itinerary', '--rental-balance'}
PORTS = [33676, 8300, 5300]
SCRUB = ('DB_URL', 'DB_USER', 'DB_PASSWORD', 'MAIL_MODE', 'EMAIL_OTP_SECRET', 'KDRIVE_TEST_DB_URL')
FLAGS = getattr(subprocess, 'CREATE_NO_WINDOW', 0)


def load_mysql_runner():
    spec = importlib.util.spec_from_file_location('c14_run_mysql', HERE / 'run-mysql.py')
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def validate_manifest(manifest, profile, suites):
    """Return the steps of a profile, refusing anything the runners would not accept."""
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
        if s['kind'] == 'native':
            assert s.get('suites') and set(s['suites']) <= set(suites), 'Native suite not registered in run-mysql.py'
        if s['kind'] == 'browser':
            script = (REPO / s['script']).resolve()
            assert script.is_relative_to(REPO / 'scripts') and script.suffix == '.cjs' and script.is_file(), 'Browser proof must be a repository script'
            assert set(s.get('flags', [])) <= BROWSER_FLAGS, 'Unknown browser flag'
            assert seen.get(s.get('needs')) == 'native', 'Browser step needs an earlier native step'
        for key in ('allowSkipped',):
            assert isinstance(s.get(key, []), list), f'{key} must list test methods'
        seen[s['id']] = s['kind']
    return steps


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
        if not (artifacts or {}).get('cleanup'):
            return 'FAIL', 'no cleanup record'
    return 'PASS', ''


def summarize(profile, steps, results):
    rows = []
    for s in steps:
        r = results.get(s['id'], {'status': 'NOT RUN', 'reason': 'not executed'})
        rows.append({'id': s['id'], 'kind': s['kind'], **r})
    ok = all(r['status'] == 'PASS' for r in rows)
    return {'profile': profile, 'status': 'PASS' if ok else 'FAIL', 'expected': len(steps),
            'executed': sum(r['status'] not in ('NOT RUN', 'BLOCKED') for r in rows),
            'missing': [r['id'] for r in rows if r['status'] in ('NOT RUN', 'BLOCKED')], 'steps': rows}


def write_summary(out, summary):
    (out / 'SUMMARY.json').write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding='utf-8')
    lines = [f"# Suite {summary['profile']}: {summary['status']}", '',
             f"Expected {summary['expected']}, executed {summary['executed']}, missing {', '.join(summary['missing']) or 'none'}.", '',
             '| Step | Kind | Status | Seconds | Tests | Reason | Evidence |', '|---|---|---|---|---|---|---|']
    for r in summary['steps']:
        c = r.get('counts') or {}
        tests = f"{c.get('tests', '')}/{c.get('failures', '')}/{c.get('errors', '')}/{c.get('skipped', '')}" if c else (str(r.get('assertions', '')) if 'assertions' in r else '')
        lines.append(f"| {r['id']} | {r['kind']} | {r['status']} | {r.get('seconds', '')} | {tests} | {r.get('reason', '')} | {r.get('evidence', '')} |")
    lines.append('')
    lines.append('Tests column: run/failures/errors/skipped for Maven and native steps, assertion count for browser steps.')
    (out / 'SUMMARY.md').write_text('\n'.join(lines) + '\n', encoding='utf-8')


def preflight(out, steps, historical):
    assert out.is_relative_to(REPO / '.runtime') and not out.exists(), 'Evidence must be a new directory under .runtime'
    assert (JAVA_HOME / 'bin').is_dir(), 'JDK 21 not found (set KDRIVE_JDK21)'
    if any(s['kind'] in ('native', 'browser') for s in steps):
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


def call(cmd, cwd, log, env=None, timeout=3600):
    # Wrappers are passed by absolute path: cmd.exe may not search the working directory.
    start = time.monotonic()
    with open(log, 'wb') as handle:
        try:
            code = subprocess.run(cmd, cwd=cwd, env=env or child_env(), stdout=handle, stderr=subprocess.STDOUT, creationflags=FLAGS, timeout=timeout).returncode
        except subprocess.TimeoutExpired:
            code = 124
    return code, round(time.monotonic() - start, 1)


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
        reports = REPO / 'backend/target/surefire-reports'
        if reports.exists():
            shutil.rmtree(reports)
        cmd = ['cmd', '/c', str(REPO / 'backend' / 'mvnw.cmd'), '-o', '-B', '-ntp']
        cmd += ['verify'] if s['kind'] == 'maven-verify' else ['-Dtest=' + ','.join(s['tests']), '-Dsurefire.failIfNoSpecifiedTests=false', 'test']
        code, seconds = call(cmd, REPO / 'backend', log)
        counts = surefire_counts(reports, None if s['kind'] == 'maven-verify' else s['tests'])
        shutil.copytree(reports, out / (s['id'] + '-reports')) if reports.exists() else None
        status, reason = judge(s, code, counts)
        return {'status': status, 'reason': reason, 'seconds': seconds, 'counts': counts, 'evidence': log.name}
    if s['kind'] == 'frontend':
        total, results = 0.0, []
        for c in s['commands']:
            env = child_env()
            env['VITE_DATA_MODE'] = 'demo' if c == 'build-demo' else env.get('VITE_DATA_MODE', 'api')
            code, seconds = call(['cmd', '/c', *FRONTEND[c]], REPO / 'frontend', out / f"{s['id']}-{c}.log", env)
            total += seconds
            results.append(code)
            if code:
                return {'status': 'FAIL', 'reason': f'{c} exit {code}', 'seconds': round(total, 1), 'evidence': f"{s['id']}-{c}.log"}
        return {'status': 'PASS', 'reason': '', 'seconds': round(total, 1), 'evidence': f"{s['id']}-*.log"}
    if s['kind'] == 'native':
        if ctx.get('copy') is None:
            copy, code, seconds = prepare_copy(out, ctx['historical'])
            ctx['copy_seconds'] = seconds
            if code:
                return {'status': 'BLOCKED', 'reason': 'backend copy package failed', 'seconds': seconds, 'evidence': 'copy-package.log'}
            ctx['copy'] = copy
        native = out / s['id']
        code, seconds = call([sys.executable, '-X', 'utf8', str(HERE / 'run-mysql.py'), '--backend-root', str(ctx['copy']), '--evidence', str(native), '--suites', *s['suites']], REPO, log)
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
        code, seconds = call([sys.executable, '-X', 'utf8', str(HERE / 'run-browser.py'), '--backend-root', str(ctx['copy']), '--backend-evidence', str(out / s['needs']),
                              '--evidence', str(target), '--browser-script', str(REPO / s['script']), *s.get('flags', [])], REPO, log)
        artifacts = {}
        if (target / 'browser-assertions.json').exists():
            artifacts['assertions'] = json.loads((target / 'browser-assertions.json').read_text(encoding='utf-8'))
        if (target / 'cleanup.json').exists():
            artifacts['cleanup'] = json.loads((target / 'cleanup.json').read_text())
        status, reason = judge(s, code, artifacts=artifacts)
        return {'status': status, 'reason': reason, 'seconds': seconds, 'assertions': len(artifacts.get('assertions') or []), 'evidence': s['id']}
    raise AssertionError(s['kind'])


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument('--profile', required=True)
    p.add_argument('--evidence', required=True)
    p.add_argument('--historical-migration')
    p.add_argument('--manifest', default=str(MANIFEST))
    p.add_argument('--dry-run', action='store_true')
    a = p.parse_args(argv)
    manifest = json.loads(Path(a.manifest).read_text(encoding='utf-8'))
    steps = validate_manifest(manifest, a.profile, load_mysql_runner().SUITES)
    out = Path(a.evidence).resolve()
    if a.dry_run:
        for s in steps:
            print(s['id'], s['kind'], ' '.join(s.get('tests') or s.get('suites') or s.get('commands') or [s.get('script', '')]))
        return 0
    historical = Path(a.historical_migration).resolve() if a.historical_migration else None
    preflight(out, steps, historical)
    out.mkdir(parents=True)
    ctx = {'historical': historical, 'results': {}, 'copy': None}
    started = time.monotonic()
    for s in steps:
        print(f"[{s['id']}] running", flush=True)
        ctx['results'][s['id']] = run_step(s, out, ctx)
        print(f"[{s['id']}] {ctx['results'][s['id']]['status']} {ctx['results'][s['id']].get('reason', '')}", flush=True)
        write_summary(out, summarize(a.profile, steps, ctx['results']))
    summary = summarize(a.profile, steps, ctx['results'])
    summary['seconds'] = round(time.monotonic() - started, 1)
    summary['copySeconds'] = ctx.get('copy_seconds')
    write_summary(out, summary)
    print(f"Profile {a.profile}: {summary['status']}", flush=True)
    return 0 if summary['status'] == 'PASS' else 1


if __name__ == '__main__':
    sys.exit(main())
