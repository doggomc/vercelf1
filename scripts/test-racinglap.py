#!/usr/bin/env python3
import importlib.util
from pathlib import Path
spec=importlib.util.spec_from_file_location('indexer',Path(__file__).with_name('fetch-racinglap.py'))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
feed={'name':'F1 TV','embed':'https://weellz.live/replay?id=abc-f1tv'}
row={'series':{'key':'f1'},'year':2026,'round':1,'type':'shootout','id':'abc','feeds':[feed,feed,{'name':'bad','embed':'https://evil.test/replay?id=x'}]}
f2=dict(row,series={'key':'f2'},type='f2-feature',id='f2f',date='2026-09-06T07:45:00Z')
result=m.parse_catalogue({'api':'racinglap','version':1,'replays':[row,f2,dict(row,year=2025),dict(row,series={'key':'wec'}),dict(row,series={'key':'f2'}),dict(row,series={'key':['f2']})]})
assert len(result)==2, result
assert result[0]['key']=='sprint-qualifying' and result[0]['series']=='f1' and result[0]['name']=='Sprint Qualifying' and result[0]['date']==''
assert result[0]['sources']==[{'label':'RacingLap · F1 TV','url':feed['embed']}]
assert result[1]=={'series':'f2','season':2026,'round':1,'key':'feature','name':'Feature Race','id':'f2f','date':'2026-09-06T07:45:00Z','sources':[{'label':'RacingLap · F1 TV','url':feed['embed']}]}, result[1]
for url in ['https://weellz.live.evil.test/replay?id=x','https://weellz.live/replay?id=x&extra=y','https://weellz.live/replay?id=x&id=y','https://weellz.live/replay?id=x#f','http://weellz.live/replay?id=x','https://weellz.live/replay']:
    assert not m.valid_embed(url), url
assert m.valid_date('2026-09-06T07:45:00Z')=='2026-09-06T07:45:00Z'
for bad in [None, '2026-09-06', '2026-13-45T99:99:99Z', 5, '2026-09-06T07:45:00+01:00']:
    assert m.valid_date(bad)=='', bad
for bad in [{}, {'api':'racinglap','version':2,'replays':[row]}, {'api':'racinglap','version':1,'replays':[]}]:
    try: m.parse_catalogue(bad)
    except ValueError: pass
    else: raise AssertionError('invalid catalogue accepted')
print('RacingLap API indexer: validation, series/season filtering, sprint mapping, dates, URL safety and deduplication passed')
