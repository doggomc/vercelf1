import { describe, it, expect, vi } from 'vitest';
import archive from '../src/data/replays-browser.json';
import { groupWeekends, safeSource, replayHref, fullRacesEvents, mergeRacingLap, parseRacingLapReplays, fetchWeekends, onCalendar, type Event, type RacingLapItem, type Series } from '../src/lib/replays-feed';
import { REPLAY_ROUNDS } from '../src/data/replay-rounds';
const rl = (over: Partial<RacingLapItem>): RacingLapItem => ({series:'f1', season:2026, round:19, key:'race', name:'Race', id:'abc', date:'', sources:[], ...over});
const feed = {label:'Weellz · F1 TV',url:'https://weellz.live/replay?id=TG5Ocb9P9Ge-f1tv'};
const event = (series: Event['series'], round=13): Event => ({ id:`${series}-${round}`, title:'Grand Prix', series, season:2026, round, circuit:'Monza', country:'Italy', sessions:[{ key:'race', name:'Race', startsAt:'', replay:{ id:'abc', publishedAt:'2026-01-01', sources:[{label:'International Feed',url:'https://weellz.live/replay?id=abc'}] } }] });
/* One page of the index, as the script writes it. */
const post = (over: Partial<{slug:string; series:Series; season:number; sessionKey:string; session:string; event:string; date:string|null; players:{provider:string;url:string}[]}>) => ({ slug:'race-f1-2026-italian-grand-prix-full-race-replay-september-6-2026-formula-1', series:'f1' as Series, season:2026, sessionKey:'race', session:'Race', event:'Italian Grand Prix', date:null, players:[{provider:'OK.ru',url:'https://ok.ru/videoembed/1'}], ...over });
const f1Event = (events: Event[], season: number, round: number) => events.find(e => e.series === 'f1' && e.season === season && e.round === round)!;
describe('replays feed', () => {
  it('groups series by race weekend and orders newest first', () => { const w=groupWeekends([event('f2'),event('f1',14),event('f1')]); expect(w.map(x=>x.round)).toEqual([14,13]);expect(w[1].events).toHaveLength(2); });
  it('only accepts approved replay embeds', () => { expect(safeSource('https://weellz.live/replay?id=abc')).toBeTruthy(); expect(safeSource('https://weellz.live.evil.test/replay?id=abc')).toBeNull();expect(safeSource('javascript:alert(1)')).toBeNull(); });
  it('accepts FileMoon and VK Video embeds and nothing that only looks like them', () => {
    expect(safeSource('https://filemoon.to/e/a52nl25lsekv/Formula1.2025.Race.mkv')).toBe('https://filemoon.to/e/a52nl25lsekv');
    expect(safeSource('https://filemoon.sx/e/ug23ugy6jgfp')).toBe('https://filemoon.sx/e/ug23ugy6jgfp');
    expect(safeSource('https://filemoon.to.evil.test/e/a52nl25lsekv')).toBeNull();
    expect(safeSource('http://filemoon.to/e/a52nl25lsekv')).toBeNull();
    expect(safeSource('https://filemoon.to/e/A52NL25LSEKV')).toBeNull();
    expect(safeSource('https://luluvdoo.com/e/j683glj2xd2k')).toBeNull();
    expect(safeSource('https://vkvideo.ru/video_ext.php?oid=-197659490&id=456242050&hash=33b53d4514244cf6&hd=4')).toBe('https://vkvideo.ru/video_ext.php?oid=-197659490&id=456242050&hash=33b53d4514244cf6&hd=4');
    // vk.com's embed page no longer plays; the same video is played from vkvideo.ru.
    expect(safeSource('https://vk.com/video_ext.php?oid=-207666197&id=456239249')).toBe('https://vkvideo.ru/video_ext.php?oid=-207666197&id=456239249');
    expect(safeSource('https://vkvideo.ru/video_ext.php?oid=-1&id=2&hash=zz')).toBeNull();
    expect(safeSource('https://vkvideo.ru/video_ext.php?oid=-1&id=2&autoplay=1')).toBeNull();
    expect(safeSource('https://vkvideo.ru.evil.test/video_ext.php?oid=-1&id=2')).toBeNull();
  });
  it('converts FullRaces Mexico into a single race with both OK.ru broadcasts', () => {
    const items = [{slug:'race-f1-2026-mexico-city-grand-prix',series:'f1' as Series,season:2026,session:'Race',sessionKey:'race',event:'Mexico City Grand Prix',date:'2026-11-01',players:[{provider:'F1TV 1080p',url:'https://ok.ru/videoembed/16714114796204'},{provider:'SkySports',url:'https://ok.ru/videoembed/16723911707308?nochat=1&autoplay=1'}]}];
    const [e] = fullRacesEvents(items);
    expect(e.round).toBe(19); expect(e.sessions[0].replay.sources.map(x=>x.label)).toEqual(['F1TV 1080p','SkySports']);
    expect(e.sessions[0].replay.sources.every(x=>x.url.includes('nochat=1'))).toBe(true);
    expect(safeSource('https://ok.ru.evil.test/videoembed/123')).toBeNull();
    expect(safeSource('https://ok.ru/videoembed/123/other')).toBeNull();
  });
  it('leads with ok.ru, then VK Video, then FileMoon', () => {
    const items = [
      {slug:'race-f1-2024-chinese-grand-prix',series:'f1' as Series,season:2024,session:'Race',sessionKey:'race',event:'Chinese Grand Prix',date:'2024-04-21',players:[
        {provider:'FileMoon',url:'https://filemoon.sx/e/0nadmgmsle3i'},
        {provider:'VK',url:'https://vkvideo.ru/video_ext.php?oid=-157043765&id=456242238&hash=2851749a002c9852&hd=4'},
        {provider:'FileMoon',url:'https://filemoon.to/e/a52nl25lsekv'},
        {provider:'OK.ru',url:'https://ok.ru/videoembed/7395075623571'}]},
      {slug:'qualifying-f1-2024-chinese-grand-prix',series:'f1' as Series,season:2024,session:'Qualifying',sessionKey:'qualifying',event:'Chinese Grand Prix',date:'2024-04-20',players:[
        {provider:'FileMoon',url:'https://filemoon.sx/e/0nadmgmsle3i'},
        {provider:'VK',url:'https://vkvideo.ru/video_ext.php?oid=-157043765&id=456242238&hash=2851749a002c9852&hd=4'}]},
    ];
    const sessions = fullRacesEvents(items).flatMap(e => e.sessions);
    expect(sessions.find(s => s.key === 'race')!.replay.sources.map(s => s.label)).toEqual(['OK.ru', 'VK', 'FileMoon', 'FileMoon']);
    expect(sessions.find(s => s.key === 'qualifying')!.replay.sources.map(s => s.label)).toEqual(['VK', 'FileMoon']);
  });
  it('keeps two series that race on the same day as two weekends, and the calendar series on one', () => {
    const nascar = { ...event('nascar', 5), circuit: 'Oct 25', country: '' };
    const indycar = { ...event('indycar', 5), circuit: 'Oct 25', country: '' };
    const weekends = groupWeekends([nascar, indycar, event('f1', 13), event('f2', 13)]);
    expect(weekends).toHaveLength(3);
    expect(weekends[0]).toMatchObject({ round: 13, circuit: 'Monza', country: 'Italy' });
    expect(weekends[0].events.map(e => e.series).sort()).toEqual(['f1', 'f2']);
    expect(weekends.slice(1).map(w => w.events[0].series).sort()).toEqual(['indycar', 'nascar']);
    expect(weekends.slice(1).every(w => w.round === 5 && w.circuit === 'Oct 25' && w.country === '')).toBe(true);
    // An F1 weekend of its own (a test, a season review) is not the calendar's either.
    const test = { ...event('f1', 27), circuit: 'Jan 26', country: '' };
    expect(groupWeekends([test, { ...event('f2', 27), circuit: 'Jan 26', country: '' }])).toHaveLength(2);
  });
  it('names each player of a race published in parts by its part', () => {
    const items = [{slug:'nascar-2021-yellawood-500-full-race-replay',series:'nascar' as Series,season:2021,session:'Race',sessionKey:'race',event:'Yellawood 500',date:null,players:[
      {provider:'Part 1',url:'https://ok.ru/videoembed/2487045589540?autoplay=1'},{provider:'Part 2',url:'https://ok.ru/videoembed/2487045392932'},{provider:'Part 3',url:'https://ok.ru/videoembed/2487045458468'}]}];
    const [e] = fullRacesEvents(items);
    expect(e.sessions).toHaveLength(1);
    expect(e.sessions[0].replay.sources.map(x=>x.label)).toEqual(['Part 1','Part 2','Part 3']);
    // The archive itself keeps the two races it holds in parts as one session each.
    const parts = Object.fromEntries(archive.items.filter(item => item.slug.startsWith('nascar-2021-') && /yellawood|coke-zero/.test(item.slug)).map(item => [item.slug, item]));
    expect(Object.keys(parts).sort()).toEqual(['nascar-2021-coke-zero-sugar-400-full-race-replay','nascar-2021-yellawood-500-full-race-replay']);
    expect(Object.values(parts).map(item => item.sessionKey)).toEqual(['race','race']);
    expect(Object.values(parts).map(item => item.players.map(p => p.provider))).toEqual([['Part 1','Part 2'],['Part 1','Part 2','Part 3']]);
  });
  it('places every Formula 1 page of the archive on a round of its own season', () => {
    const events = fullRacesEvents(archive.items);
    const f1 = events.filter(e => e.series === 'f1');
    expect(f1.length).toBeGreaterThan(0);
    for (const e of f1.filter(e => e.country)) {
      const rounds = e.season === 2026 ? null : REPLAY_ROUNDS[e.season];
      expect(e.round).toBeGreaterThanOrEqual(1);
      expect(e.title).toMatch(/Grand Prix/);
      // An older season's round comes from the baked calendar, under the calendar's own name.
      if (rounds) expect(rounds.some(r => r.round === e.round && r.name === e.title && r.locality === e.circuit)).toBe(true);
    }
    // The current season's rounds come from the calendar this page already ships.
    const current = f1.filter(e => e.season === 2026 && e.country).map(e => e.round);
    expect(current).toEqual(expect.arrayContaining(Array.from({length:20}, (_, i) => i+1)));
    expect(Math.max(...current)).toBeLessThanOrEqual(23);
    // Practice is recognised whatever the page called it.
    expect(f1Event(events, 2026, 2).sessions.map(s => s.key)).toEqual(expect.arrayContaining(['fp1', 'sprint-qualifying']));
    // Every session the archive lists has a player the cockpit can embed.
    expect(events.every(e => e.sessions.every(s => s.replay.sources.some(p => safeSource(p.url))))).toBe(true);
  });
  it('lists more than Formula 1: every other series is there, on weekends of its own', () => {
    const events = fullRacesEvents(archive.items);
    const series = new Set(events.map(e => e.series));
    expect(series.has('f1')).toBe(true);
    expect(series.size).toBeGreaterThan(1);
    for (const e of events.filter(e => !['f1','f2','f3','general','supercup'].includes(e.series))) {
      expect(e.round).toBeGreaterThanOrEqual(1); expect(e.title).toBeTruthy(); expect(e.sessions.length).toBeGreaterThan(0);
    }
    const weekends = groupWeekends(events);
    expect(weekends.every(w => w.events.every(e => e.season === w.season))).toBe(true);
  });
  it('shows the two published Qatar practice replays in the Qatar weekend', () => {
    const qatar = f1Event(fullRacesEvents(archive.items), 2026, 22);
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
  it('places an older season by name when its page carries no date', () => {
    const [e] = fullRacesEvents([post({ slug:'2015-f1-australian-grand-prix-full-race-replay', season:2015, event:'Australian Grand Prix' })]);
    expect(e).toMatchObject({ id:'fullraces-2015-1', title:'Australian Grand Prix', season:2015, round:1, circuit:'Melbourne', country:'Australia' });
    // The same place under another name finds the same round.
    const [spain] = fullRacesEvents([post({ slug:'2016-f1-spain-grand-prix-full-race-replay', season:2016, event:'Spain Grand Prix' })]);
    expect(spain).toMatchObject({ round:5, title:'Spanish Grand Prix', country:'Spain' });
  });
  it('keeps a test day off the Grand Prix that shares its name, and a show on its own weekend', () => {
    const [test] = fullRacesEvents([post({ slug:'bahrain-pre-season-1st-test-day-1-f1-2026-full-race-replay-february-11-2026', sessionKey:'session', session:'Session', event:'Bahrain Pre Season 1st Test Day 1', date:'2026-02-11' })]);
    expect(test).toMatchObject({ id:'fullraces-f1-2026-24', country:'', circuit:'Feb 11', title:'Bahrain Pre Season 1st Test Day 1' });
    const [weekend] = fullRacesEvents([
      post({ date:'2026-09-06' }),
      post({ slug:'paddock-uncut-f1-2026-italian-grand-prix-full-replay-september-3-2026', sessionKey:'paddock-uncut', session:'Paddock Uncut', date:'2026-09-03', players:[{provider:'OK.ru',url:'https://ok.ru/videoembed/2'}] }),
    ]);
    expect(weekend.round).toBe(13);
    // The race first, the show after it.
    expect(weekend.sessions.map(s => [s.key, s.name])).toEqual([['race','Race'],['paddock-uncut','Paddock Uncut']]);
  });
  it('gives a series that races elsewhere weekends of its own', () => {
    const events = fullRacesEvents([
      post({ slug:'nascar-cup-series-championship-race-full-race-replay-november-8-2026', series:'nascar', event:'Cup Series Championship Race', date:'2026-11-08' }),
      post({ slug:'formula-2-italian-grand-prix-full-race-replay-2026-f2-championship', series:'f2', sessionKey:'feature', session:'Feature Race', event:'Italian Grand Prix' }),
    ]);
    expect(events.find(e => e.series === 'nascar')).toMatchObject({ id:'fullraces-nascar-2026-1', round:1, circuit:'Nov 8', country:'' });
    // A support series still shares the Grand Prix weekend it raced at.
    expect(events.find(e => e.series === 'f2')).toMatchObject({ id:'fullraces-f2-2026-13', title:'Italian Grand Prix', circuit:'Monza', country:'Italy' });
    const weekends = groupWeekends(events);
    expect(onCalendar(weekends.find(w => w.events[0].series === 'nascar')!)).toBe(false);
    expect(onCalendar(weekends.find(w => w.events[0].series === 'f2')!)).toBe(true);
  });
  it('tells a double-header from two rounds that share a name', () => {
    const events = fullRacesEvents([
      post({ slug:'monaco-eprix-formula-e-full-race-replay-may-16-2026', series:'formulae', event:'Monaco ePrix', date:'2026-05-16' }),
      post({ slug:'monaco-eprix-formula-e-full-race-replay-may-17-2026', series:'formulae', event:'Monaco ePrix', date:'2026-05-17', players:[{provider:'OK.ru',url:'https://ok.ru/videoembed/2'}] }),
      post({ slug:'nascar-cook-out-400-full-race-replay-march-29-2026', series:'nascar', event:'Cook Out 400', date:'2026-03-29' }),
      post({ slug:'nascar-cook-out-400-full-race-replay-august-15-2026', series:'nascar', event:'Cook Out 400', date:'2026-08-15', players:[{provider:'OK.ru',url:'https://ok.ru/videoembed/3'}] }),
    ]);
    // Two races on consecutive days are one weekend with two sessions, not two sources of one.
    expect(events.filter(e => e.series === 'formulae')).toHaveLength(1);
    expect(events.find(e => e.series === 'formulae')!.sessions.map(s => [s.key, s.name, s.startsAt])).toEqual([['race-1','Race 1','2026-05-16'],['race-2','Race 2','2026-05-17']]);
    // The same name five months apart is two rounds.
    expect(events.filter(e => e.series === 'nascar').map(e => e.round)).toEqual([1, 2]);
  });
  it('leaves out what the cockpit cannot play or did not write itself', () => {
    expect(fullRacesEvents([
      post({ players: [] }),
      post({ series: 'wec' as Series }),
      post({ players: [{ provider: 'x', url: 'https://evil.test/videoembed/1' }] }),
      post({ slug: 'x' }),
      post({ season: 1899 }),
      post({}),
    ])).toHaveLength(1);
  });
  it('merges RacingLap into matching sessions without duplicates and adds missing sessions', () => {
    const existing = fullRacesEvents([{slug:'race-f1-2026-mexico-city-grand-prix',series:'f1' as Series,season:2026,sessionKey:'race',event:'Mexico City',date:'2026-11-01',players:[{provider:'SkySports',url:'https://ok.ru/videoembed/123'}]}]);
    const items = [rl({id:'TG5Ocb9P9Ge',sources:[feed,feed]}), rl({key:'fp1',name:'Practice 1',id:'practice',sources:[feed]}), rl({id:'bad',sources:[{label:'bad',url:'https://evil.test/replay?id=bad'}]}), rl({series:'f2',key:'race'}), rl({key:'race',name:''})];
    const [merged] = mergeRacingLap(existing,items);
    expect(merged.id).toBe(existing[0].id);
    expect(merged.sessions.find(s=>s.key==='race')!.replay.sources.map(s=>s.label)).toEqual(['SkySports','RacingLap · F1 TV']);
    // A session only RacingLap lists keeps the identity it was published under.
    expect(merged.sessions.find(s=>s.key==='fp1')!.replay.sources).toHaveLength(1);
    expect(merged.sessions.find(s=>s.key==='fp1')!.replay.id).toBe('practice');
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
      const qatar=weekends.find(w=>w.round===22&&w.season===2026&&w.events.some(e=>e.series==='f1'))!;
      const race=qatar.events.find(e=>e.series==='f1')!.sessions.find(s=>s.key==='race')!;
      expect(race.replay.sources.map(s=>s.url)).toContain('https://weellz.live/replay?id=newrace');
      expect(new URL(race.replay.sources[0].url).hostname).toBe('ok.ru');
      const f2=qatar.events.find(e=>e.series==='f2')!;
      // The bundled F2 qualifying of the same weekend is kept beside the live feature race, which
      // the archive already lists from another provider: the live feed joins that session.
      expect(f2.sessions.map(s=>s.key)).toEqual(expect.arrayContaining(['qualifying','feature']));
      expect(f2.sessions.find(s=>s.key==='feature')!.replay.sources.map(s=>s.url)).toContain('https://weellz.live/replay?id=newrace');
      expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllGlobals(); }
  });
  it('falls back to the bundled archive when the live catalogue fails', async () => {
    vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new Error('offline')));
    try {
      const weekends=await fetchWeekends();
      const race=weekends.find(w=>w.round===22&&w.season===2026&&w.events.some(e=>e.series==='f1'))!.events.find(e=>e.series==='f1')!.sessions.find(s=>s.key==='race')!;
      expect(race.replay.sources.some(s=>s.url==='https://weellz.live/replay?id=nVvDAzB3o6d')).toBe(true);
      expect(new URL(race.replay.sources[0].url).hostname).toBe('ok.ru');
    } finally { vi.unstubAllGlobals(); }
  });
  it('uses event and session identifiers in links', () => { const e=event('f1');expect(replayHref(e,e.sessions[0])).toBe('/replay-cockpit?e=f1-13&s=race'); });
});
