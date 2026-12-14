import datetime as dt
import http.server
import io
import json
import os
import subprocess
import sys
import tempfile
import threading
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import check_itinerary_readiness as readiness  # noqa: E402

HOURS = {'state': 'INTERVALS', 'intervals': [{'start': '07:00', 'end': '17:00', 'nextDay': False}]}


def location(name='Bảo tàng Chăm', status='ACTIVE', lon=108.22317, lat=16.0602, duration=60, weekly=None,
             exceptions=None):
    days = {day: HOURS for day in readiness.DAYS} if weekly is None else weekly
    return {'name': name, 'status': status, 'longitude': lon, 'latitude': lat,
            'metadata': {'timezone': 'Asia/Ho_Chi_Minh', 'weekly': days, 'exceptions': exceptions or {},
                         'durationMinutes': duration}}


class Stub(http.server.BaseHTTPRequestHandler):
    routes = {}
    seen = []

    def do_GET(self):
        Stub.seen.append(('GET', self.path))
        body = Stub.routes.get(self.path.split('?')[0])
        if body is None:
            self.send_response(404)
            self.end_headers()
            return
        data = json.dumps(body).encode('utf-8')
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):  # the script must never write
        Stub.seen.append(('POST', self.path))
        self.send_response(405)
        self.end_headers()

    def log_message(self, *args):
        pass


class LocationAnalysisTest(unittest.TestCase):
    def test_active_place_with_hours_duration_and_region_is_usable(self):
        item = readiness.analyze_location(location())
        self.assertTrue(item['usable'])
        self.assertEqual(item['problems'], [])

    def test_inactive_place_without_hours_or_duration_lists_every_problem(self):
        unknown = {day: {'state': 'UNKNOWN', 'intervals': []} for day in readiness.DAYS}
        item = readiness.analyze_location(location(status='INACTIVE', duration=None, weekly=unknown))
        self.assertFalse(item['usable'])
        self.assertEqual(item['problems'], ['not ACTIVE', 'no visit duration', 'opening hours unknown'])

    def test_missing_metadata_counts_as_unknown_hours_and_no_duration(self):
        view = {'name': 'X', 'status': 'ACTIVE', 'longitude': 108.2, 'latitude': 16.0, 'metadata': None}
        self.assertEqual(readiness.analyze_location(view)['problems'], ['no visit duration', 'opening hours unknown'])

    def test_some_unknown_days_are_named(self):
        weekly = {day: HOURS for day in readiness.DAYS}
        weekly['MONDAY'] = {'state': 'UNKNOWN', 'intervals': []}
        self.assertEqual(readiness.analyze_location(location(weekly=weekly))['problems'], ['hours unknown on MON'])

    def test_place_outside_the_graph_region_is_not_usable(self):
        # Hà Nội is far outside the Huế - Đà Nẵng graph.
        item = readiness.analyze_location(location(lon=105.85, lat=21.03))
        self.assertFalse(item['inRegion'])
        self.assertEqual(item['problems'], ['outside the routing region'])

    def test_region_edges_are_inside(self):
        self.assertTrue(readiness.in_bbox(107.4, 15.4))
        self.assertTrue(readiness.in_bbox(108.8, 16.7))
        self.assertFalse(readiness.in_bbox(108.81, 16.0))
        self.assertFalse(readiness.in_bbox(None, 16.0))

    def test_trip_date_uses_the_exception_before_the_weekday(self):
        closed = {'2026-12-15': {'state': 'CLOSED', 'intervals': []}}
        item = readiness.analyze_location(location(exceptions=closed), dt.date(2026, 12, 15))
        self.assertEqual(item['problems'], ['CLOSED on 2026-12-15'])
        self.assertTrue(readiness.analyze_location(location(exceptions=closed), dt.date(2026, 12, 16))['usable'])

    def test_trip_date_open_by_exception_ignores_unknown_weekdays(self):
        unknown = {day: {'state': 'UNKNOWN', 'intervals': []} for day in readiness.DAYS}
        open_all_day = {'2026-12-15': {'state': 'OPEN_24H', 'intervals': []}}
        item = readiness.analyze_location(location(weekly=unknown, exceptions=open_all_day), dt.date(2026, 12, 15))
        self.assertTrue(item['usable'], item['problems'])
        self.assertEqual(item['problems'], [])

    def test_trip_date_open_keeps_other_unknown_days_as_a_note(self):
        weekly = {day: HOURS for day in readiness.DAYS}
        weekly['SUNDAY'] = {'state': 'UNKNOWN', 'intervals': []}
        item = readiness.analyze_location(location(weekly=weekly), dt.date(2026, 12, 15))  # a Tuesday
        self.assertTrue(item['usable'], item['problems'])
        self.assertEqual(item['notes'], ['hours unknown on SUN'])
        sunday = readiness.analyze_location(location(weekly=weekly), dt.date(2026, 12, 20))
        self.assertEqual(sunday['problems'], ['UNKNOWN on 2026-12-20'])

    def test_trip_date_closed_on_weekday_is_not_usable(self):
        weekly = {day: HOURS for day in readiness.DAYS}
        weekly['TUESDAY'] = {'state': 'CLOSED', 'intervals': []}
        item = readiness.analyze_location(location(weekly=weekly), dt.date(2026, 12, 15))
        self.assertEqual(item['problems'], ['CLOSED on 2026-12-15'])

    def test_closed_every_day_without_a_date_is_not_usable(self):
        closed = {day: {'state': 'CLOSED', 'intervals': []} for day in readiness.DAYS}
        item = readiness.analyze_location(location(weekly=closed))
        self.assertFalse(item['usable'])
        self.assertEqual(item['problems'], ['no open day in the week'])

    def test_one_open_day_without_a_date_is_usable(self):
        weekly = {day: {'state': 'CLOSED', 'intervals': []} for day in readiness.DAYS}
        weekly['SATURDAY'] = {'state': 'OPEN_24H', 'intervals': []}
        self.assertTrue(readiness.analyze_location(location(weekly=weekly))['usable'])

    def test_branch_outside_the_region_cannot_start_a_plan(self):
        inside = readiness.analyze_branch({'name': 'Đà Nẵng', 'status': 'ACTIVE', 'longitude': 108.2, 'latitude': 16.05})
        outside = readiness.analyze_branch({'name': 'TP. HCM', 'status': 'ACTIVE', 'longitude': 106.7, 'latitude': 10.8})
        self.assertTrue(inside['canStartPlan'])
        self.assertEqual(outside['problems'], ['outside the routing region'])


class LiveChecksTest(unittest.TestCase):
    def setUp(self):
        Stub.routes = {}
        Stub.seen = []
        self.server = http.server.HTTPServer(('127.0.0.1', 0), Stub)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.base = f'http://127.0.0.1:{self.server.server_address[1]}'

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def ready_routes(self, gemini='NOT_CHECKED', route_preview=True):
        Stub.routes = {
            '/api/v1/health': {'status': 'UP', 'ai': {'gemini': {'readiness': gemini},
                                                       'osrm': {'routePreviewEnabled': route_preview}}},
            '/api/v1/branches': [{'name': 'Đà Nẵng', 'status': 'ACTIVE'}, {'name': 'Cũ', 'status': 'INACTIVE'}],
            '/route/v1/driving/108.22317,16.0602;108.263527,16.0043044': {'code': 'Ok', 'routes': [{'distance': 8123}]},
        }

    def run_main(self, *extra):
        out = io.StringIO()
        old = sys.stdout
        sys.stdout = out
        try:
            code = readiness.main(['--base-url', self.base + '/api/v1', '--osrm-url', self.base, *extra])
        finally:
            sys.stdout = old
        return code, out.getvalue()

    def test_wrong_json_shapes_are_not_ready_and_do_not_crash(self):
        Stub.routes = {
            '/api/v1/health': [],
            '/api/v1/branches': {'items': []},
            '/route/v1/driving/108.22317,16.0602;108.263527,16.0043044': ['Ok'],
        }
        code, text = self.run_main()
        self.assertEqual(code, 1, text)
        self.assertIn('[NOT READY] health: unexpected health response shape', text)
        self.assertIn('[NOT READY] branches: unexpected branch list shape', text)
        self.assertIn('[NOT READY] osrm: unexpected OSRM response shape', text)

    def test_wrong_nested_shapes_are_reported_not_raised(self):
        Stub.routes = {
            '/api/v1/health': {'status': 'UP', 'ai': ['x']},
            '/api/v1/branches': ['Đà Nẵng'],
            '/route/v1/driving/108.22317,16.0602;108.263527,16.0043044': {'code': 'Ok', 'routes': [8123]},
        }
        code, text = self.run_main()
        self.assertEqual(code, 1, text)
        self.assertIn('[NOT READY] health: route preview disabled', text)
        self.assertIn('[NOT READY] branches: unexpected branch list shape', text)
        self.assertIn('[NOT READY] osrm: unexpected OSRM response shape', text)

    def test_all_live_checks_ready_only_use_get(self):
        self.ready_routes()
        code, text = self.run_main()
        self.assertEqual(code, 0, text)
        self.assertIn('[READY] osrm: probe drive 8.1 km', text)
        self.assertIn('[READY] branches: 1 active branch(es)', text)
        self.assertTrue(Stub.seen)
        self.assertTrue(all(method == 'GET' for method, _ in Stub.seen))

    def test_missing_gemini_key_is_only_a_note(self):
        self.ready_routes(gemini='NOT_CONFIGURED')
        code, text = self.run_main()
        self.assertEqual(code, 0, text)
        self.assertIn('explanation uses the backend template', text)

    def test_route_preview_off_is_not_ready(self):
        self.ready_routes(route_preview=False)
        code, text = self.run_main()
        self.assertEqual(code, 1)
        self.assertIn('route preview disabled', text)

    def test_osrm_down_is_not_ready(self):
        self.ready_routes()
        del Stub.routes['/route/v1/driving/108.22317,16.0602;108.263527,16.0043044']
        code, text = self.run_main()
        self.assertEqual(code, 1)
        self.assertIn('[NOT READY] osrm: OSRM not reachable', text)

    def test_backend_down_is_not_ready(self):
        # Nothing answers health or branches (404 from the stub) and OSRM is missing too.
        code, text = self.run_main('--timeout', '1')
        self.assertEqual(code, 1)
        self.assertIn('[NOT READY] health: backend not reachable', text)
        self.assertIn('[NOT READY] branches: branch list not readable', text)


class OfflineFilesTest(unittest.TestCase):
    def write(self, data):
        handle = tempfile.NamedTemporaryFile('w', suffix='.json', delete=False, encoding='utf-8')
        json.dump(data, handle, ensure_ascii=False)
        handle.close()
        self.addCleanup(os.unlink, handle.name)
        return handle.name

    def run_offline(self, *args):
        out = io.StringIO()
        old = sys.stdout
        sys.stdout = out
        try:
            return readiness.main(['--offline', *args]), out.getvalue()
        finally:
            sys.stdout = old

    def test_too_few_usable_places_is_not_ready(self):
        path = self.write([location(), location(name='B', status='INACTIVE')])
        code, text = self.run_offline('--locations-json', path)
        self.assertEqual(code, 1)
        self.assertIn('1 of 2 usable (need 3)', text)
        self.assertIn('-- B: not ACTIVE', text)

    def test_enough_usable_places_and_a_branch_in_region_is_ready(self):
        places = self.write([location(name=str(i)) for i in range(3)])
        branches = self.write([{'name': 'Đà Nẵng', 'status': 'ACTIVE', 'longitude': 108.2, 'latitude': 16.05}])
        code, text = self.run_offline('--locations-json', places, '--branch-coordinates-json', branches)
        self.assertEqual(code, 0, text)

    def test_offline_without_files_is_refused(self):
        with self.assertRaises(SystemExit) as raised:
            readiness.main(['--offline'])
        self.assertEqual(raised.exception.code, 2)

    def run_script(self, *args):
        script = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'check_itinerary_readiness.py')
        env = dict(os.environ, PYTHONIOENCODING='cp1252')
        env.pop('PYTHONUTF8', None)
        return subprocess.run([sys.executable, '-X', 'utf8=0', script, '--offline', *args],
                              capture_output=True, env=env, timeout=60)

    def test_vietnamese_names_print_on_a_cp1252_console(self):
        places = self.write([location(name='Bảo tàng Điêu khắc Chăm'), location(name='Chùa Linh Ứng', duration=None),
                             location(name='Ngũ Hành Sơn')])
        done = self.run_script('--locations-json', places)
        text = done.stdout.decode('utf-8')
        self.assertEqual(done.returncode, 1, done.stderr.decode('utf-8', 'replace'))
        self.assertNotIn(b'Traceback', done.stderr)
        self.assertIn('ok Bảo tàng Điêu khắc Chăm: usable', text)
        self.assertIn('-- Chùa Linh Ứng: no visit duration', text)
        self.assertIn('2 of 3 usable (need 3)', text)

    def test_vietnamese_names_print_as_json_on_a_cp1252_console(self):
        places = self.write([location(name='Chùa Linh Ứng')])
        done = self.run_script('--json', '--min-locations', '1', '--locations-json', places)
        self.assertEqual(done.returncode, 0, done.stderr.decode('utf-8', 'replace'))
        result = json.loads(done.stdout.decode('utf-8'))
        self.assertEqual(result['locations']['items'][0]['name'], 'Chùa Linh Ứng')

    def test_non_list_file_is_refused(self):
        path = self.write({'locations': []})
        with self.assertRaises(ValueError):
            readiness.main(['--offline', '--locations-json', path])


if __name__ == '__main__':
    unittest.main()
