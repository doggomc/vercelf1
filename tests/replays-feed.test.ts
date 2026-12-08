import { describe, it, expect, vi } from 'vitest';
import archive from '../src/data/replays-browser.json';
import { groupWeekends, safeSource, replayHref, fullRacesEvents, mergeRacingLap, parseRacingLapReplays, fetchWeekends, type Event, type RacingLapItem } from '../src/lib/replays-feed';
const rl = (over: Partial<RacingLapItem>): RacingLapItem => ({series:'f1', season:2026, round:19, key:'race', name:'Race', id:'abc', date:'', sources:[], ...over});
const feed = {label:'Weellz · F1 TV',url:'https://weellz.live/replay?id=TG5Ocb9P9Ge-f1tv'};
const event = (series: Event['series'], round=13): Event => ({ id:`${series}-${round}`, title:'Grand Prix', series, season:2026, round, circuit:'Monza', country:'Italy', sessions:[{ key:'race', name:'Race', startsAt:'', replay:{ id:'abc', publishedAt:'2026-01-01', sources:[{label:'International Feed',url:'https://weellz.live/replay?id=abc'}] } }] });
describe('replays feed', () => {
  it('groups series by race weekend and orders newest first', () => { const w=groupWeekends([event('f2'),event('f1',14),event('f1')]); expect(w.map(x=>x.round)).toEqual([14,13]);expect(w[1].events).toHaveLength(2); });
  it('only accepts approved replay embeds', () => { expect(safeSource('https://weellz.live/replay?id=abc')).toBeTruthy(); expect(safeSource('https://weellz.live.evil.test/replay?id=abc')).toBeNull();expect(safeSource('javascript:alert(1)')).toBeNull(); });
  it('converts FullRaces Mexico into a single race with both OK.ru broadcasts', () => {
    const items = [{slug:'race-f1-2026-mexico-city-grand-prix',season:2026,session:'Race',sessionKey:'race',event:'Mexico City Grand Prix',date:'2026-11-01',players:[{provider:'F1TV 1080p',url:'https://ok.ru/videoembed/16714114796204'},{provider:'SkySports',url:'https://ok.ru/videoembed/16723911707308?nochat=1&autoplay=1'}]}];
    const [e] = fullRacesEvents(items);
    expect(e.round).toBe(19); expect(e.sessions[0].replay.sources.map(x=>x.label)).toEqual(['F1TV 1080p','SkySports']);
    expect(e.sessions[0].replay.sources.every(x=>x.url.includes('nochat=1'))).toBe(true);
    expect(safeSource('https://ok.ru.evil.test/videoembed/123')).toBeNull();
    expect(safeSource('https://ok.ru/videoembed/123/other')).toBeNull();
  });
  it('includes every indexed 2026 round through 20 and recognises FullRaces practice spellings', () => {
    const events = fullRacesEvents(archive.items);
    expect(events.filter(e => e.season === 2026).map(e => e.round)).toEqual(expect.arrayContaining(Array.from({length:20}, (_, i) => i+1)));
    const china = events.find(e => e.season === 2026 && e.round === 2)!;
    expect(china.sessions.map(s => s.key)).toEqual(expect.arrayContaining(['fp1', 'sprint-qualifying']));
  });
  it('shows the two published Qatar practice replays in the Qatar weekend', () => {
    const qatar = fullRacesEvents(archive.items).find(e => e.season === 2026 && e.round === 22)!;
    expect(qatar.country).toBe('Qatar');
    expect(qatar.sessions.map(s => s.key)).toEqual(expect.arrayContaining(['fp1', 'fp2']));
    expect(qatar.sessions.filter(s => ['fp1','fp2'].includes(s.key)).every(s => s.replay.sources.some(p => p.url.startsWith('https://ok.ru/videoembed/')))).toBe(true);
    const merged = mergeRacingLap([qatar], archive.racinglap as RacingLapItem[])[0];
    // ok.ru leads every session that has one and RacingLap follows it as the backup.
    const racingLap = (key: string) => merged.sessions.find(s => s.key === key)!.replay.sources.filter(s => s.url.startsWith('https://weellz.live/'));
    const leads = (key: string) => merged.sessions.find(s => s.key === key)!.replay.sources.slice(0, -2);
    expect(racingLap('qualifying').map(s => s.label)).toEqual(['RacingLap · International Feed', 'RacingLap · F1 TV']);
    expect(racingLap('qualifying').map(s => s.url)).toEqual(['https://weellz.live/replay?id=qCeEK5gEL1j', 'https://weellz.live/replay?id=qCeEK5gEL1j-f1tv']);
    expect(leads('qualifying').length).toBeGreaterThan(0);
    expect(leads('qualifying').every(s => s.url.startsWith('https://ok.ru/videoembed/'))).toBe(true);
    expect(racingLap('fp3').map(s => s.label)).toEqual(['RacingLap · International Feed', 'RacingLap · F1 TV']);
    expect(racingLap('fp3').map(s => s.url)).toEqual(['https://weellz.live/replay?id=rjczS3llXCT', 'https://weellz.live/replay?id=rjczS3llXCT-f1tv']);
    expect(leads('fp3').every(s => s.url.startsWith('https://ok.ru/videoembed/'))).toBe(true);
    for (const key of ['fp1', 'fp2']) {
      const sources = merged.sessions.find(s => s.key === key)!.replay.sources;
      expect(sources.map(s => s.label)).toEqual(['OK.ru 1080p', 'RacingLap · International Feed', 'RacingLap · F1 TV']);
    }

  });
  it('merges RacingLap into matching sessions without duplicates and adds missing sessions', () => {
    const existing = fullRacesEvents([{slug:'race-f1-2026-mexico-city-grand-prix',season:2026,sessionKey:'race',event:'Mexico City',date:'2026-11-01',players:[{provider:'SkySports',url:'https://ok.ru/videoembed/123'}]}]);
    const items = [rl({id:'TG5Ocb9P9Ge',sources:[feed,feed]}), rl({key:'fp1',name:'Practice 1',id:'practice',sources:[feed]}), rl({id:'bad',sources:[{label:'bad',url:'https://evil.test/replay?id=bad'}]}), rl({series:'f2',key:'race'}), rl({key:'race',name:''})];
    const [merged] = mergeRacingLap(existing,items);
    expect(merged.id).toBe(existing[0].id);
    expect(merged.sessions.find(s=>s.key==='race')!.replay.sources.map(s=>s.label)).toEqual(['SkySports','RacingLap · F1 TV']);
    expect(merged.sessions.find(s=>s.key==='fp1')!.replay.sources).toHaveLength(1);
    expect(existing[0].sessions[0].replay.sources).toHaveLength(1);
  });
  it('creates a missing 2026 weekend from the schedule and rejects unsupported seasons', () => {
    const item = rl({sources:[{label:'Weellz',url:'https://weellz.live/replay?id=abc'}]});
    const merged = mergeRacingLap([], [item,{...item,season:2025}]);
    expect(merged).toHaveLength(1); expect(merged[0].round).toBe(19); expect(merged[0].sessions[0].key).toBe('race');
  });
  it('puts every support series in its own event, in weekend order, with the provider date', () => {
    const url = (id: string) => `https://weellz.live/replay?id=${id}`;
    const items = [
      rl({series:'f2',round:13,key:'feature',name:'Feature Race',id:'f2f',date:'2026-09-06T07:45:00Z',sources:[{label:'RacingLap · International Feed',url:url('f2f')}]}),
      rl({series:'f2',round:13,key:'practice',name:'Practice',id:'f2p',date:'2026-09-04T09:05:00Z',sources:[{label:'RacingLap · International Feed',url:url('f2p')}]}),
      rl({series:'f2',round:13,key:'sprint',name:'Sprint Race',id:'f2s',date:'2026-09-05T12:15:00Z',sources:[{label:'RacingLap · International Feed',url:url('f2s')}]}),
      rl({series:'f2',round:13,key:'qualifying',name:'Qualifying',id:'f2q',date:'2026-09-04T12:55:00Z',sources:[{label:'RacingLap · International Feed',url:url('f2q')}]}),
      rl({series:'general',round:18,key:'race-2',name:'Race 2',id:'a2',date:'2026-10-24T23:00:00Z',sources:[{label:'RacingLap · International Feed',url:url('a2')}]}),
      rl({series:'supercup',round:13,key:'race',name:'Race',id:'p1',date:'2026-09-06T09:45:00Z',sources:[{label:'RacingLap · International Feed',url:url('p1')}]}),
      rl({round:13,key:'qualifying',id:'f1q',sources:[{label:'RacingLap · International Feed',url:url('f1q')}]}),
      // Not a session this series publishes, and a weekend that is not on the schedule.
      rl({series:'f2',round:13,key:'fp1',name:'Practice 1',id:'x',sources:[{label:'RacingLap',url:url('x')}]}),
      rl({series:'f2',round:40,key:'practice',name:'Practice',id:'y',sources:[{label:'RacingLap',url:url('y')}]}),
    ];
    const events = mergeRacingLap([], items);
    expect(events.map(e => e.id)).toEqual(['racinglap-f2-2026-13','racinglap-general-2026-18','racinglap-supercup-2026-13','fullraces-2026-13']);
    const f2 = events[0];
    expect(f2.series).toBe('f2'); expect(f2.title).toBe('Italian Grand Prix'); expect(f2.circuit).toBe('Monza'); expect(f2.country).toBe('Italy');
    expect(f2.sessions.map(s => s.key)).toEqual(['practice','qualifying','sprint','feature']);
    expect(f2.sessions.map(s => s.name)).toEqual(['Practice','Qualifying','Sprint Race','Feature Race']);
    expect(f2.sessions.map(s => s.startsAt)).toEqual(['2026-09-04T09:05:00Z','2026-09-04T12:55:00Z','2026-09-05T12:15:00Z','2026-09-06T07:45:00Z']);
    expect(f2.sessions[0].replay.sources[0].url).toBe(url('f2p'));
    expect(events[1].country).toBe('United States');
    // The support series share the F1 weekend card; the F1 session keeps its own.
    const monza = groupWeekends(events).find(w => w.round === 13)!;
    expect(monza.events.map(e => e.series)).toEqual(['f2','supercup','f1']);
    expect(monza.events.find(e => e.series === 'f1')!.sessions.map(s => s.key)).toEqual(['qualifying']);
  });
  it('automatically picks up newly published RacingLap sessions and rejects unsafe feeds', async () => {
    const row={id:'newrace',series:{key:'f1'},year:2026,round:22,type:'race',feeds:[{name:'International Feed',embed:'https://weellz.live/replay?id=newrace'},{name:'bad',embed:'https://weellz.live/replay?id=abc&url=https://evil.test'}]};
    const payload={api:'racinglap',version:1,replays:[row,{...row,series:{key:'f2'}},{...row,year:2025},{...row,series:{key:'wec'}},{...row,series:{key:'f2'},type:'f2-feature',id:'newf2',date:'2026-11-29T12:00:00Z'},{...row,series:{key:'constructor'}},{...row,type:'constructor'}]};
    const parsed = parseRacingLapReplays(payload);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].sources).toHaveLength(1);
    // An F2 session is not an F1 session: same round, same key, different series.
    expect(parsed[1]).toEqual({series:'f2',season:2026,round:22,key:'feature',name:'Feature Race',id:'newf2',date:'2026-11-29T12:00:00Z',sources:[{label:'RacingLap · International Feed',url:'https://weellz.live/replay?id=newrace'}]});
    expect(()=>parseRacingLapReplays({api:'racinglap',version:2,replays:[]})).toThrow();
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(JSON.stringify(payload))));
    try {
      const weekends=await fetchWeekends();
      const qatar=weekends.find(w=>w.round===22&&w.season===2026)!;
      const race=qatar.events.find(e=>e.series==='f1')!.sessions.find(s=>s.key==='race')!;
      expect(race.replay.sources.map(s=>s.url)).toContain('https://weellz.live/replay?id=newrace');
      expect(new URL(race.replay.sources[0].url).hostname).toBe('ok.ru');
      const f2=qatar.events.find(e=>e.series==='f2')!;
      expect(f2.sessions.find(s=>s.key==='feature')!.replay.id).toBe('newf2');
      // The bundled F2 qualifying of the same weekend is kept beside it.
      expect(f2.sessions.map(s=>s.key)).toEqual(expect.arrayContaining(['qualifying','feature']));
      expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllGlobals(); }
  });
  it('falls back to the bundled archive when the live catalogue fails', async () => {
    vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new Error('offline')));
    try {
      const weekends=await fetchWeekends();
      const race=weekends.find(w=>w.round===22&&w.season===2026)!.events[0].sessions.find(s=>s.key==='race')!;
      expect(race.replay.sources.some(s=>s.url==='https://weellz.live/replay?id=nVvDAzB3o6d')).toBe(true);
      expect(new URL(race.replay.sources[0].url).hostname).toBe('ok.ru');
    } finally { vi.unstubAllGlobals(); }
  });
  it('uses event and session identifiers in links', () => { const e=event('f1');expect(replayHref(e,e.sessions[0])).toBe('/replay-cockpit?e=f1-13&s=race'); });
});
