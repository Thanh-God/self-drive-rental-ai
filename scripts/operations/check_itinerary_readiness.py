"""Read-only readiness check for the sightseeing itinerary before a demo.

Live checks (GET only, no login, no database access, no secrets read):
- backend /api/v1/health: status UP, route preview enabled, Gemini readiness (key presence only);
- public /api/v1/branches: active branches;
- OSRM on 127.0.0.1:5000: one short drive inside the regional graph.

Offline checks on files the Admin exported from their own signed-in session (this script never logs in):
- --locations-json: the Admin list of /api/v1/admin/locations;
- --branch-coordinates-json: the Admin list of /api/v1/admin/branch-coordinates.
A location is usable by the itinerary when it is ACTIVE, has a visit duration, has known hours on the trip day and
lies inside the routing graph region. A branch can start a plan only when it lies inside that region.

Exit code 0 when every check that ran is ready, 1 otherwise, 2 on bad arguments.
"""
import argparse
import datetime as dt
import json
import sys
import urllib.error
import urllib.request

# Bounding box of the registered regional OSRM graph (graph-manifest.json): lon/lat, Huế - Đà Nẵng - Hội An.
GRAPH_BBOX = (107.4, 15.4, 108.8, 16.7)
# Two points in Đà Nẵng (Cham Sculpture Museum -> Marble Mountains) for the OSRM probe.
OSRM_PROBE = ((108.22317, 16.0602), (108.263527, 16.0043044))
NOT_OPEN = ('UNKNOWN', 'CLOSED')
DAYS = ('MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY')


def get_json(url, timeout=5.0):
    request = urllib.request.Request(url, headers={'Accept': 'application/json'}, method='GET')
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode('utf-8'))


def as_dict(value):
    return value if isinstance(value, dict) else {}


def in_bbox(longitude, latitude, bbox=GRAPH_BBOX):
    if longitude is None or latitude is None:
        return False
    west, south, east, north = bbox
    return west <= float(longitude) <= east and south <= float(latitude) <= north


def hours_state(metadata, day):
    """State of the weekly hours on a weekday name; a date exception wins when a date is given."""
    if not metadata:
        return 'UNKNOWN'
    weekly = metadata.get('weekly') or {}
    return (weekly.get(day) or {}).get('state') or 'UNKNOWN'


def day_hours(metadata, date):
    if date is not None:
        special = (metadata or {}).get('exceptions') or {}
        if date.isoformat() in special:
            return (special[date.isoformat()] or {}).get('state') or 'UNKNOWN'
        return hours_state(metadata, DAYS[date.weekday()])
    return None


def analyze_location(view, date=None, bbox=GRAPH_BBOX):
    metadata = view.get('metadata') or {}
    duration = metadata.get('durationMinutes')
    states = {day: hours_state(metadata, day) for day in DAYS}
    unknown_days = [day for day in DAYS if states[day] == 'UNKNOWN']
    problems, notes = [], []
    if view.get('status') != 'ACTIVE':
        problems.append('not ACTIVE')
    if not isinstance(duration, int) or duration <= 0:
        problems.append('no visit duration')
    unknown_text = 'hours unknown on ' + ','.join(day[:3] for day in unknown_days)
    if date is not None:
        # Only the trip date matters; a date exception wins over the weekday hours.
        on_date = day_hours(metadata, date)
        if on_date in NOT_OPEN:
            problems.append(f'{on_date} on {date.isoformat()}')
        if unknown_days and len(unknown_days) < len(DAYS):
            notes.append(unknown_text)
    elif len(unknown_days) == len(DAYS):
        problems.append('opening hours unknown')
    elif unknown_days:
        problems.append(unknown_text)
    elif all(state in NOT_OPEN for state in states.values()):
        problems.append('no open day in the week')
    if not in_bbox(view.get('longitude'), view.get('latitude'), bbox):
        problems.append('outside the routing region')
    return {'name': view.get('name'), 'status': view.get('status'), 'durationMinutes': duration,
            'unknownDays': len(unknown_days), 'inRegion': in_bbox(view.get('longitude'), view.get('latitude'), bbox),
            'usable': not problems, 'problems': problems, 'notes': notes}


def analyze_branch(view, bbox=GRAPH_BBOX):
    problems = []
    if view.get('status') != 'ACTIVE':
        problems.append('not ACTIVE')
    if not in_bbox(view.get('longitude'), view.get('latitude'), bbox):
        problems.append('outside the routing region')
    return {'name': view.get('name'), 'status': view.get('status'), 'canStartPlan': not problems,
            'problems': problems}


def check_health(base_url, timeout):
    try:
        health = get_json(base_url.rstrip('/') + '/health', timeout)
    except (urllib.error.URLError, OSError, ValueError) as error:
        return {'ready': False, 'detail': f'backend not reachable: {error.__class__.__name__}'}
    if not isinstance(health, dict):
        return {'ready': False, 'detail': 'unexpected health response shape'}
    ai = as_dict(health.get('ai'))
    osrm = as_dict(ai.get('osrm'))
    gemini = as_dict(ai.get('gemini'))
    problems = []
    if health.get('status') != 'UP':
        problems.append('backend not UP')
    if not osrm.get('routePreviewEnabled'):
        problems.append('route preview disabled (start with --routing)')
    # Gemini only words the explanation; without it the backend template is shown, so this is a note, not a failure.
    note = 'Gemini key set (explanation by Gemini)' if gemini.get('readiness') == 'NOT_CHECKED' \
        else 'no Gemini key: the explanation uses the backend template'
    return {'ready': not problems, 'detail': '; '.join(problems) or 'backend UP, route preview enabled',
            'note': note}


def check_branches(base_url, timeout):
    try:
        branches = get_json(base_url.rstrip('/') + '/branches', timeout)
    except (urllib.error.URLError, OSError, ValueError) as error:
        return {'ready': False, 'detail': f'branch list not readable: {error.__class__.__name__}'}
    if not isinstance(branches, list) or not all(isinstance(b, dict) for b in branches):
        return {'ready': False, 'detail': 'unexpected branch list shape'}
    active = [b.get('name') for b in branches if b.get('status') == 'ACTIVE']
    return {'ready': bool(active), 'detail': f'{len(active)} active branch(es)', 'active': active}


def check_osrm(osrm_url, timeout):
    (lon1, lat1), (lon2, lat2) = OSRM_PROBE
    url = f'{osrm_url.rstrip("/")}/route/v1/driving/{lon1},{lat1};{lon2},{lat2}?overview=false'
    try:
        body = get_json(url, timeout)
    except (urllib.error.URLError, OSError, ValueError) as error:
        return {'ready': False, 'detail': f'OSRM not reachable: {error.__class__.__name__}'}
    if not isinstance(body, dict):
        return {'ready': False, 'detail': 'unexpected OSRM response shape'}
    routes = body.get('routes') or []
    if not isinstance(routes, list) or (routes and not isinstance(routes[0], dict)):
        return {'ready': False, 'detail': 'unexpected OSRM response shape'}
    if body.get('code') != 'Ok' or not routes:
        return {'ready': False, 'detail': f'OSRM answered {body.get("code")}'}
    return {'ready': True, 'detail': f'probe drive {routes[0].get("distance", 0) / 1000:.1f} km'}


def load_list(path):
    with open(path, encoding='utf-8') as handle:
        data = json.load(handle)
    if not isinstance(data, list):
        raise ValueError(f'{path} must hold a JSON list')
    return data


def report(args):
    result = {}
    if not args.offline:
        result['health'] = check_health(args.base_url, args.timeout)
        result['branches'] = check_branches(args.base_url, args.timeout)
        result['osrm'] = check_osrm(args.osrm_url, args.timeout)
    if args.locations_json:
        locations = [analyze_location(v, args.date) for v in load_list(args.locations_json)]
        usable = [l for l in locations if l['usable']]
        result['locations'] = {'ready': len(usable) >= args.min_locations,
                               'detail': f'{len(usable)} of {len(locations)} usable (need {args.min_locations})',
                               'items': locations}
    if args.branch_coordinates_json:
        branches = [analyze_branch(v) for v in load_list(args.branch_coordinates_json)]
        starters = [b for b in branches if b['canStartPlan']]
        result['branchRegion'] = {'ready': bool(starters),
                                  'detail': f'{len(starters)} of {len(branches)} branches inside the region',
                                  'items': branches}
    return result


def print_report(result, out=None):
    out = out or sys.stdout
    for name, check in result.items():
        out.write(f'[{"READY" if check["ready"] else "NOT READY"}] {name}: {check["detail"]}\n')
        if check.get('note'):
            out.write(f'    note: {check["note"]}\n')
        for item in check.get('items', []):
            flag = 'ok ' if not item['problems'] else '-- '
            out.write(f'    {flag}{item["name"]}: {"; ".join(item["problems"]) or "usable"}\n')
            for note in item.get('notes', []):
                out.write(f'       note: {note}\n')


def parse_date(text):
    return dt.date.fromisoformat(text)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--base-url', default='http://127.0.0.1:8080/api/v1')
    parser.add_argument('--osrm-url', default='http://127.0.0.1:5000')
    parser.add_argument('--offline', action='store_true', help='skip the live backend and OSRM checks')
    parser.add_argument('--locations-json', help='Admin export of /api/v1/admin/locations')
    parser.add_argument('--branch-coordinates-json', help='Admin export of /api/v1/admin/branch-coordinates')
    parser.add_argument('--date', type=parse_date, help='trip date (YYYY-MM-DD) to check opening hours on')
    parser.add_argument('--min-locations', type=int, default=3)
    parser.add_argument('--timeout', type=float, default=5.0)
    parser.add_argument('--json', action='store_true', help='print the result as JSON')
    args = parser.parse_args(argv)
    if args.offline and not (args.locations_json or args.branch_coordinates_json):
        parser.error('--offline needs --locations-json or --branch-coordinates-json')
    if args.min_locations < 1:
        parser.error('--min-locations must be at least 1')
    result = report(args)
    # Place names are Vietnamese; a Windows console defaults to cp1252 and would stop mid-report.
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
    if args.json:
        json.dump(result, sys.stdout, ensure_ascii=False, indent=2)
        sys.stdout.write('\n')
    else:
        print_report(result)
    return 0 if all(check['ready'] for check in result.values()) else 1


if __name__ == '__main__':
    sys.exit(main())
