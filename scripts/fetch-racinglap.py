#!/usr/bin/env python3
"""Refresh the bundled replay index (F1 and its support series) from RacingLap's public API.

Run manually: python3 scripts/fetch-racinglap.py
One API request per run; deployed visitors make no RacingLap catalogue requests.
The last good catalogue is retained if fetching or validation fails.
"""
import json
import re
import sys
from datetime import datetime
import urllib.parse
import urllib.request
from pathlib import Path

API = 'https://racinglap.net/api/v1/replays.json'
OUT = Path(__file__).resolve().parent.parent / 'src/data/racinglap-replays.json'
BROWSER = OUT.parent / 'replays-browser.json'
SEASONS = (2026,)
# RacingLap's series keys, and the session types it publishes for each: (our key, its name).
SERIES = {'f1':'f1', 'f2':'f2', 'f3':'f3', 'f1a':'general', 'psc':'supercup'}


def support_types(prefix):
    return {f'{prefix}-practice':('practice', 'Practice'), f'{prefix}-qualifying':('qualifying', 'Qualifying'),
            f'{prefix}-sprint':('sprint', 'Sprint Race'), f'{prefix}-feature':('feature', 'Feature Race'),
            f'{prefix}-feature-race-1':('feature-1', 'Feature Race 1'), f'{prefix}-feature-race-2':('feature-2', 'Feature Race 2')}


SESSION_TYPES = {
    'f1': {'fp1':('fp1', 'Practice 1'), 'fp2':('fp2', 'Practice 2'), 'fp3':('fp3', 'Practice 3'), 'race':('race', 'Race'),
           'qualifying':('qualifying', 'Qualifying'), 'sprint':('sprint', 'Sprint'),
           'shootout':('sprint-qualifying', 'Sprint Qualifying'), 'sprint-qualifying':('sprint-qualifying', 'Sprint Qualifying')},
    'f2': support_types('f2'), 'f3': support_types('f3'),
    'f1a': {'f1a-practice':('practice', 'Practice'), 'f1a-qualifying':('qualifying', 'Qualifying'), 'f1a-race-1':('race-1', 'Race 1'),
            'f1a-race-2':('race-2', 'Race 2'), 'f1a-race-3':('race-3', 'Race 3')},
    'psc': {'psc-qualifying':('qualifying', 'Qualifying'), 'psc-race':('race', 'Race')},
}


def valid_date(value):
    if not isinstance(value, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z', value):
        return ''
    try:
        datetime.strptime(value, '%Y-%m-%dT%H:%M:%SZ')
    except ValueError:
        return ''
    return value


def valid_embed(value):
    if not isinstance(value, str) or len(value) > 512:
        return False
    try:
        u = urllib.parse.urlsplit(value)
        q = urllib.parse.parse_qs(u.query, keep_blank_values=True, strict_parsing=True)
        return (u.scheme == 'https' and u.netloc == 'weellz.live' and u.path == '/replay'
                and not u.fragment and set(q) == {'id'} and len(q['id']) == 1
                and bool(re.fullmatch(r'[A-Za-z0-9_-]{1,120}', q['id'][0])))
    except ValueError:
        return False


def parse_catalogue(data):
    if not isinstance(data, dict) or data.get('api') != 'racinglap' or data.get('version') != 1 or not isinstance(data.get('replays'), list):
        raise ValueError('Unexpected RacingLap API response')
    entries = []
    for row in data['replays']:
        if not isinstance(row, dict) or not isinstance(row.get('series'), dict) or not isinstance(row['series'].get('key'), str):
            continue
        series_key = row['series']['key']
        session = SESSION_TYPES.get(series_key, {}).get(row.get('type')) if isinstance(row.get('type'), str) else None
        season, rnd, replay_id = row.get('year'), row.get('round'), row.get('id')
        if series_key not in SERIES or not session or season not in SEASONS or not isinstance(rnd, int) or isinstance(rnd, bool) or not 1 <= rnd <= 24 or not isinstance(replay_id, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,120}', replay_id):
            continue
        key, session_name = session
        feeds = row.get('feeds')
        if not isinstance(feeds, list):
            continue
        sources, seen = [], set()
        for feed in feeds:
            if not isinstance(feed, dict):
                continue
            name, url = feed.get('name'), feed.get('embed')
            if not isinstance(name, str) or not name.strip() or not valid_embed(url) or url in seen:
                continue
            sources.append({'label':'RacingLap · ' + name.strip()[:60], 'url':url})
            seen.add(url)
        if sources:
            entries.append({'series':SERIES[series_key], 'season':season, 'round':rnd, 'key':key, 'name':session_name, 'id':replay_id,
                            'date':valid_date(row.get('date')), 'sources':sources})
    if not entries:
        raise ValueError('No supported replays found; refusing to overwrite index')
    return entries


def main():
    request = urllib.request.Request(API, headers={'User-Agent':'FreeF1-Replay-Indexer/1.0', 'Accept':'application/json'})
    with urllib.request.urlopen(request, timeout=25) as response:
        raw = response.read(3_000_001)
    if len(raw) > 3_000_000:
        raise ValueError('RacingLap API response too large')
    entries = parse_catalogue(json.loads(raw))
    combined = json.loads(BROWSER.read_text(encoding='utf-8'))
    if not isinstance(combined, dict) or not isinstance(combined.get('items'), list):
        raise ValueError('FullRaces browser index is invalid')
    combined['racinglap'] = entries
    data = {'source':API, 'items':entries}
    temp, temp_browser = OUT.with_suffix('.tmp'), BROWSER.with_suffix('.tmp')
    try:
        temp.write_text(json.dumps(data, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
        temp_browser.write_text(json.dumps(combined, ensure_ascii=False, separators=(',',':')), encoding='utf-8')
        temp.replace(OUT)
        temp_browser.replace(BROWSER)
    finally:
        temp.unlink(missing_ok=True)
        temp_browser.unlink(missing_ok=True)
    print(f'Saved {len(entries)} sessions, {sum(len(e["sources"]) for e in entries)} feeds, using 1 RacingLap API request.')

if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        print('Refresh failed:', exc, file=sys.stderr)
        sys.exit(1)
