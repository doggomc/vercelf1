import { streamCategory } from '../src/lib/stream-categories';
import { describe, expect, it, vi } from 'vitest';
import {
  buildPrivateCockpitHref,
  safeStreamArtwork,
  compareStreamProviders,
  isDirectoryLive,
  buildStreamfreeUrls,
  buildTimstreamsUrls,
  buildZliveUrls,
  buildAuraUrls,
  buildBintvUrls,
  buildNtvUrls,
  parseEmbedse,
  buildEmbedseUrls,
  buildMatchoraUrls,
  parseMatchora,
  parseNtvRaptor,
  parseBintvStreams,
  normalizeBintvChannels,
  parseBintvEventPages,
  expandBintvEventCards,
  bintvPlayerKey,
  resolveBintvEventPlayer,
  resolveBintvEventPlayers,
  parseAuraEvents,
  parseZliveSports,
  extractTimstreamsPlayer,
  parseTimstreamsEvents,
  parseTimstreamsTime,
  parseStreamfreeStreams,
  fetchAllOtherStreams,
  isEmbdlolF1Channel,
  isFormula1Text,
  parseEmbdlolStruct,
  parsePpvStreams,
  parsePrivateCockpitParams,
  parseWeeloEvents,
  parseRacingLapOther,
  RACINGLAP_ARCHIVE,
} from '../src/lib/other-streams';

describe('Other streams filtering & private cockpit resolution', () => {
  it('keeps safe provider artwork and rejects unsafe image URLs', () => {
    expect(safeStreamArtwork('javascript:alert(1)')).toBeUndefined();
    expect(safeStreamArtwork('http://example.com/p.jpg')).toBeUndefined();
    expect(safeStreamArtwork('https://127.0.0.1/p.jpg')).toBeUndefined();
    expect(safeStreamArtwork('https://user:pass@example.com/p.jpg')).toBeUndefined();
    expect(safeStreamArtwork('https://i.ibb.co/1YTCVJ7W/image.png')).toBeUndefined();
    expect(safeStreamArtwork('https://ibb.co/example')).toBeUndefined();
    expect(safeStreamArtwork('https://imgbb.com/example.png')).toBeUndefined();
    expect(safeStreamArtwork('https://notibb.co/p.png')).toBe('https://notibb.co/p.png');
    expect(safeStreamArtwork('https://image.discovery.indazn.com/ca/v2/ca/image?id=abc&amp;amp;amp;quality=70'))
      .toBe('https://image.discovery.indazn.com/ca/v2/ca/image?id=abc&quality=70');
    expect(safeStreamArtwork('/img/test.png','https://tim-streams.com')).toBe('https://tim-streams.com/img/test.png');
    const sf = parseStreamfreeStreams({streams:[{name:'Team A vs Team B',category:'soccer',league:'League',iframe:'https://strmfree.st/embed/soccer/team-a-vs-team-b',thumbnail_url:'https://streamfree.top/thumbnails/match',team1:{logo:'https://a.espncdn.com/a.png'},team2:{logo:'https://a.espncdn.com/b.png'}}]});
    expect(sf[0].artwork).toBe('https://streamfree.top/thumbnails/match');
    expect(sf[0].teamLogos).toHaveLength(2);
    const ppv = parsePpvStreams({timestamp:1900000000,streams:[{category:'Football',streams:[{name:'Team A vs Team B',tag:'League',uri_name:'match',iframe:'https://taifood-blog.asia/embed/match',starts_at:1899999900,poster:'https://static.ppvservices.st/assets/thumb/match.jpg'}]}]});
    expect(ppv[0].artwork).toBe('https://static.ppvservices.st/assets/thumb/match.jpg');
    expect(ppv[0].league).toBe('League');
  });

  it('lists validated EmbedSE servers as separate event cards including F1', () => {
    const now=1900000000000;
    const match={id:'Ab12Cd34',title:'Team A vs Team B',sport:'soccer',league:'Premier League',start:1899999900,end:1900003600,home_logo:'https://embedse.com/logos/a.webp',away_logo:'https://embedse.com/logos/b.webp',streams:[{id:'abc',server:1,name:'Alpha'},{id:'def',server:2,name:'Bravo'},{server:0,name:'Bad'}]};
    const cards=parseEmbedse({ok:true,matches:[match,{...match,id:'F1test',title:'Formula 1'}]},now);
    expect(cards.map(x=>x.title)).toEqual(['Team A vs Team B · Alpha','Team A vs Team B · Bravo','Formula 1 · Alpha','Formula 1 · Bravo']);
    expect(cards[0].teamLogos).toHaveLength(2);
    expect(parsePrivateCockpitParams(new URL(buildPrivateCockpitHref(cards[1]),'https://site.example').search)?.embedUrl).toBe('https://embedse.com/m/Ab12Cd34/2');
    expect(buildEmbedseUrls('../../bad')).toBeNull();
    expect(parseEmbedse({ok:true,matches:[]},now)).toEqual([]);
  });

  it('adds live Matchora sports channel players including F1', () => {
    const now = 1900000000000;
    const base = {id:'event1', home:'Team A', away:'Team B', sport:'Football', league:'League', kickoff:1899999000, live:true, finished:false, channels:[{id:'12345',name:'Sports HD',playing:true,dead:false},{id:'12346',name:'F1',playing:true}]};
    const items = parseMatchora({events:[base, {...base,id:'future',kickoff:1900000001}, {...base,id:'f1',league:'Formula 1'}, {...base,id:'non-sport',sport:'Movies'}, {...base,id:'finished',finished:true}]},now);
    expect(items).toHaveLength(4);
    expect(items[0].embedUrl).toBe('https://matchora.st/embed/channel/12345');
    expect(items[0].fallbackUrl).toBe('https://matchora.pro/embed/channel/12345');
    expect(parsePrivateCockpitParams(buildPrivateCockpitHref(items[0]).split('?')[1])?.embedUrl).toBe(items[0].embedUrl);
    expect(buildMatchoraUrls('../unsafe')).toBeNull();
  });
  it('fetches the current Matchora API and falls back on failure or malformed data', async () => {
    const now = Date.now();
    const event = {id:'123',home:'Team A',away:'Team B',sport:'Soccer',league:'League',kickoff:Math.floor(now/1000)-60,live:true,finished:false,channels:[{id:'456',name:'Sport HD',playing:true,dead:false}]};
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async input => {
      const url = String(input); calls.push(url);
      if (url.startsWith('https://matchora.st/')) throw new Error('offline');
      if (url.startsWith('https://matchora.pro/')) return new Response(JSON.stringify({notEvents: []}),{status:200});
      if (url.startsWith('https://johoha.cyou/')) return new Response(JSON.stringify({events:[event]}),{status:200});
      throw new Error('offline');
    };
    const result = await fetchAllOtherStreams({fetchImpl,skipRacingLap:true});
    expect(result.providerOk.matchora).toBe(true);
    expect(result.counts.matchora).toBe(1);
    expect(calls.filter(x=>/matchora\.st|matchora\.pro|johoha\.cyou/.test(x))).toEqual([
      'https://matchora.st/api/v1/schedule?watchable=1&live=1', 'https://matchora.pro/api/v1/schedule?watchable=1&live=1', 'https://johoha.cyou/api/v1/schedule?watchable=1&live=1'
    ]);
    expect(result.items.find(item=>item.provider==='matchora')?.embedUrl).toBe('https://matchora.st/embed/channel/456');
  });
  it('accepts a valid empty Matchora schedule without querying backups', async () => {
    const calls:string[] = [];
    const fetchImpl: typeof fetch = async input => {
      const url = String(input); calls.push(url);
      if (url.startsWith('https://matchora.st/')) return new Response(JSON.stringify({events:[]}),{status:200});
      throw new Error('offline');
    };
    const result = await fetchAllOtherStreams({fetchImpl,skipRacingLap:true});
    expect(result.providerOk.matchora).toBe(true);
    expect(result.counts.matchora).toBe(0);
    expect(calls.some(url=>url.startsWith('https://matchora.pro/') || url.startsWith('https://johoha.cyou/'))).toBe(false);
  });
  it('reports Matchora unavailable if every domain fails', async () => {
    const fetchImpl: typeof fetch = async () => { throw new Error('offline'); };
    const result = await fetchAllOtherStreams({fetchImpl,skipRacingLap:true});
    expect(result.providerOk.matchora).toBe(false);
  });
  it('hides scheduled streams from the directory, including unconfirmed past starts', () => {
    const item = parseNtvRaptor({success:true,all:[{id:'ppv-2',title:'Teams',category:'Football',date:2000000000000,live:false,sources:[{url:'https://taifood-blog.asia/embed/soccer/match'}]}]}, 1900000000000)[0];
    expect(isDirectoryLive(item)).toBe(false);
    expect(isDirectoryLive({...item, status:'live'})).toBe(true);
    expect(isDirectoryLive({...item, status:undefined})).toBe(true);
  });

  it('orders PPV, EMB and StreamFree first, with the remaining providers alphabetically', () => {
    const labels = {embedse:'EmbedSE',matchora:'Matchora', esportex:'EmbedSportex', ppv:'PPV', embdlol:'EMB', strmfree:'StreamFree', aura:'Aura Sports', bintv:'BinTV', ntv:'NTV Raptor', timstreams:'TimStreams', weelo:'Weelo', zlive:'ZLive'};
    const providers: Array<keyof typeof labels> = ['zlive','embdlol','aura','strmfree','ppv','bintv'];
    expect(providers.sort((a,b)=>compareStreamProviders(a,b,labels))).toEqual(['ppv','embdlol','strmfree','aura','bintv','zlive']);
  });

  it('adds NTV Raptor sports with direct player embeds and correct status', () => {
    const now = Date.parse('2026-11-15T14:00:00Z');
    const items = parseNtvRaptor({success:true,all:[
      {id:'ppv-1',title:'NFL Network',category:'American Football',tournament:'24/7 channel',live:true,date:0,sources:[{source:'main',url:'https://taifood-blog.asia/embed/nfl-network'},{source:'sd',url:'https://taifood-blog.asia/embed/nfl-network_540p'}]},
      {id:'ppv-2',title:'Team A vs Team B',category:'Football',date:now+3600000,live:false,sources:[{source:'main',url:'https://taifood-blog.asia/embed/soccer/match'}]},
      {id:'ppv-3',title:'Cartoon Channel',category:'24/7 Streams',tournament:'24/7 channel',live:true,sources:[{url:'https://taifood-blog.asia/embed/cartoon'}]},
      {id:'ppv-4',title:'Formula 1 Grand Prix',category:'Motorsport',live:true,sources:[{url:'https://taifood-blog.asia/embed/f1'}]},
      {id:'ppv-5',title:'Bad',category:'Football',live:true,sources:[{url:'https://evil.example/embed/test'}]},
    ]},now);
    expect(items.map(i=>i.title)).toEqual(['NFL Network','Team A vs Team B','Cartoon Channel','Formula 1 Grand Prix']);
    expect(items[0].alwaysLive).toBe(true);
    expect(items[1].status).toBe('scheduled');
    const resolved = parsePrivateCockpitParams(new URL(buildPrivateCockpitHref(items[1]), 'https://www.freef1.online').search);
    expect(resolved?.embedUrl).toBe('https://taifood-blog.asia/embed/soccer/match');
    expect(resolved?.status).toBe('scheduled');
    expect(buildNtvUrls('../bad')).toBeNull();
  });

  it('reports fast providers before slow providers finish, without changing the final result', async () => {
    vi.useFakeTimers();
    try {
      const updates: Array<{provider:string; ok:boolean; count:number}> = [];
      const mockFetch: typeof fetch = async input => {
        const url = String(input);
        if (url.includes('api.ppv.st')) return new Response(JSON.stringify({streams:[{category:'American Football',streams:[{name:'NFL Network',always_live:1,uri_name:'nfl-network',iframe:'https://taifood-blog.asia/embed/nfl-network'}]}]}),{status:200});
        if (url.includes('source=bintv')) return new Promise<Response>(resolve => setTimeout(() => resolve(new Response(JSON.stringify({channels:[]}),{status:200})),10000));
        throw new Error('offline');
      };
      let finished = false;
      const pending = fetchAllOtherStreams({fetchImpl:mockFetch,skipRacingLap:true,onProvider:update=>updates.push({provider:update.provider,ok:update.ok,count:update.items.length})}).then(result=>{finished=true; return result;});
      await vi.advanceTimersByTimeAsync(1);
      expect(finished).toBe(false);
      expect(updates).toContainEqual({provider:'ppv',ok:true,count:1});
      expect(updates.some(x=>x.provider==='bintv')).toBe(false);
      await vi.advanceTimersByTimeAsync(10000);
      const result = await pending;
      expect(result.providerOk.bintv).toBe(true);
      expect(result.counts.ppv).toBe(1);
      expect(updates).toContainEqual({provider:'bintv',ok:true,count:0});
    } finally { vi.useRealTimers(); }
  });
  it('ignores errors from progress observers', async () => {
    const mockFetch: typeof fetch = async input => {
      if (String(input).includes('api.ppv.st')) return new Response(JSON.stringify({streams:[]}),{status:200});
      throw new Error('offline');
    };
    const result = await fetchAllOtherStreams({fetchImpl:mockFetch,skipRacingLap:true,onProvider:()=>{throw new Error('observer');}});
    expect(result.providerOk.ppv).toBe(true);
  });
  it('fetches NTV independently and avoids duplicate PPV player URLs', async () => {
    const mockFetch: typeof fetch = async input => {
      if (String(input).includes('ntv.cx')) return new Response(JSON.stringify({success:true,all:[{id:'ppv-1',title:'NFL Network',category:'American Football',tournament:'24/7 channel',live:true,sources:[{source:'main',url:'https://taifood-blog.asia/embed/nfl-network'}]}]}),{status:200});
      if (String(input).includes('api.ppv.st')) return new Response(JSON.stringify({timestamp:1794753000,streams:[{category:'American Football',streams:[{name:'NFL Network',always_live:1,uri_name:'nfl-network',iframe:'https://taifood-blog.asia/embed/nfl-network'}]}]}),{status:200});
      throw new Error('offline');
    };
    const result = await fetchAllOtherStreams({fetchImpl:mockFetch});
    expect(result.providerOk.ntv).toBe(true);
    expect(result.counts.ppv).toBe(1);
    expect(result.counts.ntv).toBe(0);
    expect(result.items.filter(i=>i.embedUrl==='https://taifood-blog.asia/embed/nfl-network')).toHaveLength(1);
  });

  it('adds BinTV events and 24/7 channels with validated player-only URLs', () => {
    const encode = (url: string) => btoa(url).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    const id = encode('https://ehgembxe.cfd/bintv/test-123');
    const wrapper = `https://bintv-admin.pages.dev/?id=${id}`;
    const events = parseBintvStreams({
      'Live Events': [{ID:'ev1',Name:'Teams',Category:'Soccer',Status:'Live',Streams:[{Name:'HD',Iframe:wrapper}]}],
      'Upcoming Events': [{ID:'ev2',Name:'Teams tomorrow',Category:'Basketball',Date:'2026-11-15 18:00 UTC',Streams:[{Name:'HD',Iframe:wrapper}]}],
      '24/7 Channels': [
        {ID:'ch1',Name:'ESPN',Streams:[{Name:'ESPN',Iframe:wrapper}]},
        {ID:'ch2',Name:'Cartoon Network',Streams:[{Name:'Cartoon',Iframe:wrapper}]},
        {ID:'ch3',Name:'Sky Sports F1',Streams:[{Name:'Sky Sports F1',Iframe:wrapper}]},
        {ID:'ch4',Name:'Bad Sport',Streams:[{Name:'Bad',Iframe:`https://bintv-admin.pages.dev/?id=${encode('https://evil.example/abc')}`}]},
      ],
    });
    expect(events.map(e => e.title)).toEqual(['Teams', 'Teams tomorrow', 'ESPN', 'Cartoon Network', 'Sky Sports F1']);
    expect(events[0].embedUrl).toBe(wrapper);
    expect(events[1].startAt).toBe(Date.parse('2026-11-15T18:00:00Z'));
    expect(events[2].alwaysLive).toBe(true);
    const resolved = parsePrivateCockpitParams(new URL(buildPrivateCockpitHref(events[1]), 'https://www.freef1.online').search);
    expect(resolved?.embedUrl).toBe(events[1].embedUrl);
    expect(resolved?.status).toBe('scheduled');
    expect(buildBintvUrls(encode('https://ehgembxe.cfd/bintv/test-123'))?.embedUrl).toContain('bintv-admin.pages.dev');
    expect(buildBintvUrls(encode('https://shoewiki.click/bintv/test-123'))?.embedUrl).toContain('bintv-admin.pages.dev');
    expect(buildBintvUrls(encode('https://prodigyliquise.ddns.net/bintv/test-123'))?.embedUrl).toContain('bintv-admin.pages.dev');
    expect(buildBintvUrls(encode('https://bintvapp1.pages.dev/player/?d=eyJ1IjoiYQ'))).toEqual({ embedUrl: 'https://bintvapp1.pages.dev/player/?d=eyJ1IjoiYQ', fallbackUrl: 'https://bintvapp1.pages.dev/player/?d=eyJ1IjoiYQ' });
    expect(buildBintvUrls(encode('https://bintvapp1.pages.dev/player/?d=eyJ1IjoiYQ&x=1'))).toBeNull();
    expect(buildBintvUrls(encode('https://shoewiki.click.evil.example/bintv/test'))).toBeNull();
    expect(buildBintvUrls(encode('https://shoewiki.click/not-bintv/test'))).toBeNull();
    expect(buildBintvUrls(encode('https://evil.example/abc'))).toBeNull();
    expect(buildBintvUrls(encode('https://ehgembxe.cfd/bintv/test?x=1'))).toBeNull();
    expect(buildBintvUrls(encode('https://ehgembxe.cfd.evil.example/bintv/test'))).toBeNull();
  });

  it('normalizes current BinTV 24/7 channels with safe source URLs', () => {
    const catalogue = normalizeBintvChannels({channels:[
      {url:'sport', name:'Sport Channel', logo:'https://cdn.example/channel.jpg', streams:[{name:'HD',url:'https://ehgembxe.cfd/feed-123'},{name:'Rotated',url:'https://shoewiki.click/rotated-1'},{name:'bad',url:'https://evil.example/feed'},{name:'evil',url:'https://ehgembxe.cfd.evil.test/feed'},{name:'query',url:'https://ehgembxe.cfd/feed?redirect=bad'}]},
      {url:'sky-f1', name:'Sky Sports F1', streams:[{name:'HD',url:'https://shoewiki.click/sky-123'}]},
    ]});
    const items = parseBintvStreams(catalogue);
    expect(items).toHaveLength(3);
    expect(items[0].title).toBe('Sport Channel · HD');
    expect(items[1].embedUrl).toBe(`https://bintv-admin.pages.dev/?id=${btoa('https://shoewiki.click/bintv/rotated-1').replace(/=/g,'')}`);
    expect(items[0].artwork).toBe('https://cdn.example/channel.jpg');
    expect(items[0].embedUrl).toBe(`https://bintv-admin.pages.dev/?id=${btoa('https://ehgembxe.cfd/bintv/feed-123').replace(/=/g,'')}`);
    expect(items[2].title).toBe('Sky Sports F1');
    expect(items[2].embedUrl).toBe(`https://bintv-admin.pages.dev/?id=${btoa('https://shoewiki.click/bintv/sky-123').replace(/=/g,'')}`);
    expect(() => normalizeBintvChannels({})).toThrow();
  });

  it('includes all four Sky Sports F1 feeds from the BinTV match page including German', () => {
    const catalogue = normalizeBintvChannels({channels:[
      {url:'sky-sports-f1', name:'Sky Sports F1', streams:[
        {name:'English', url:'https://prodigyliquise.ddns.net/f596f98r-6977'},
        {name:'Italian', url:'https://prodigyliquise.ddns.net/t5mpn192-6504'},
        {name:'German', url:'https://prodigyliquise.ddns.net/78hy66n6-8198'},
        {name:'4K HEVC', url:'https://prodigyliquise.ddns.net/c89vxrvc-5087', vip:true},
      ]},
      {url:'dazn-f1', name:'DAZN F1', streams:[
        {name:'TimStreams', url:'https://prodigyliquise.ddns.net/5rvazszz-6983'},
      ]},
    ]});
    const items = parseBintvStreams(catalogue);
    expect(items.map(i => i.title)).toEqual([
      'Sky Sports F1 · English',
      'Sky Sports F1 · Italian',
      'Sky Sports F1 · German',
      'Sky Sports F1 · 4K HEVC',
      'DAZN F1',
    ]);
    expect(items[3]?.tag).toBe('BinTV · 4K HEVC · VIP');
    expect(items[0]?.tag).toBe('BinTV · English');
    expect(items.every(i => i.embedUrl.startsWith('https://bintv-admin.pages.dev/?id='))).toBe(true);
  });

  it('leaves out the 24/7 channels the provider no longer serves', () => {
    const catalogue = normalizeBintvChannels({channels:[
      {url:'gone', name:'Gone Channel', streams:[{name:'HD',url:'https://prodigyliquise.ddns.net/1gv2rhxc-4292'}]},
      {url:'up', name:'Live Channel', streams:[{name:'HD',url:'https://prodigyliquise.ddns.net/live-1'}]},
    ]});
    const items = parseBintvStreams(catalogue);
    expect(items).toHaveLength(1);
    expect(items[0].title).toContain('Live Channel');
  });

  it('discovers BinTV event pages from the new feed without exposing raw sources', () => {
    const event={event_name:'Chelsea Vs Arsenal',Category:'Soccer',status:'LIVE',eventInfo:{teamA:'Chelsea',teamB:'Arsenal',teamAFlag:'https://img.example/a.png',teamBFlag:'https://img.example/b.png',event_logo:'http://img.example/league.png',eventName:'Premier League',startTime:'02/12/2026 03:30:00 PM'},streams:[{stream_url:'https://media.example/a.mpd'}]};
    const items=parseBintvEventPages({matches:[event,event,{...event,status:'FINISHED'},{...event,event_name:'Formula 1'}]}, Date.parse('2026-12-02T09:00:00Z'));
    expect(items).toHaveLength(2); expect(items[0].embedUrl).toBe('https://bintvapp1.pages.dev/matches/chelsea-vs-arsenal/admin');
    expect(items[1].embedUrl).toBe('https://bintvapp1.pages.dev/matches/formula-1/admin');
    expect(items[0].teamLogos).toEqual(['https://img.example/a.png','https://img.example/b.png']);
    expect(items[0].tournamentLogo).toBe('https://img.example/league.png');
    expect(parsePrivateCockpitParams(new URL(buildPrivateCockpitHref(items[0]),'https://site.example').search)?.embedUrl).toBe(items[0].embedUrl);
    expect(buildBintvUrls('event-../../evil')).toBeNull();
    // Same-side motorsport/F1 cards use eventInfo.eventName and never cross-merge two-team feeds.
    const sameSide = {event_name:'Formula 1 vs Formula 1',Category:'Motorsport',status:'LIVE',eventInfo:{teamA:'Formula 1',teamB:'Formula 1',eventName:'Formula 1',startTime:'02/12/2026 03:30:00 PM'},streams:[{channel_name:'Sky F1',stream_url:'https://cdn.example/f1.mpd'}]};
    const f1Pages = parseBintvEventPages({matches:[sameSide]}, Date.parse('2026-12-02T09:00:00Z'));
    expect(f1Pages.map(x => x.title)).toEqual(['Formula 1']);
    expect(f1Pages[0]?.embedUrl).toBe('https://bintvapp1.pages.dev/matches/formula-1/admin');
    const f1Players = resolveBintvEventPlayers({matches:[sameSide]}, f1Pages[0]!.id, null, {events:[{name:'Formula 1 vs Formula 1',time:'2026-12-02T16:30',streams:[{name:'Wrong',url:'https://prodigyliquise.ddns.net/bad-1'}]}]});
    expect(f1Players.map(x => x.label)).toEqual(['Sky F1']);
    // TimStreams naive times are parsed in America/New_York (EST = UTC-5 in December: 04:30 EST = 09:30Z).
    const chelseaPlayers = resolveBintvEventPlayers({matches:[event]}, items[0].id, null, {events:[{name:'Chelsea vs Arsenal',time:'2026-12-02T04:30',streams:[{name:'TimEST',url:'https://prodigyliquise.ddns.net/tim-1'}]}]});
    expect(chelseaPlayers.some(x => x.label === 'TimEST')).toBe(true);
    // The same wall-clock time misread as UTC (or UTC+2) would miss the 3h kickoff window — prove EST is used:
    const missPlayers = resolveBintvEventPlayers({matches:[event]}, items[0].id, null, {events:[{name:'Chelsea vs Arsenal',time:'2026-12-02T09:30',streams:[{name:'WrongTZ',url:'https://prodigyliquise.ddns.net/tim-2'}]}]});
    expect(missPlayers.some(x => x.label === 'WrongTZ')).toBe(false);
    // Long base64url-wrapped bintvapp1 player URLs (> 800 encoded chars) still resolve.
    const longD = 'A'.repeat(900);
    const wrappedPlayer = Buffer.from(`https://bintvapp1.pages.dev/player/?d=${longD}`).toString('base64url');
    expect(buildBintvUrls(wrappedPlayer)?.embedUrl).toBe(`https://bintvapp1.pages.dev/player/?d=${longD}`);
    const longChannel = Buffer.from(`https://prodigyliquise.ddns.net/bintv/${'a'.repeat(160)}`).toString('base64url');
    expect(buildBintvUrls(longChannel)).not.toBeNull();
    expect(buildBintvUrls('a'.repeat(801))).toBeNull();
  });

  it('creates a separate catalogue card and stable cockpit link for each BinTV event source', () => {
    const event={event_name:'Chelsea Vs Arsenal',Category:'Soccer',status:'LIVE',eventInfo:{teamA:'Chelsea',teamB:'Arsenal',eventName:'Premier League',startTime:'02/12/2026 03:30:00 PM'},streams:[{channel_name:'English HD',stream_url:'https://cdn.example/a.mpd'},{channel_name:'French HD',stream_url:'https://cdn.example/b.mpd'},{channel_name:'Bad',stream_url:'https://127.0.0.1/b.mpd'}]};
    const payload={matches:[event]};
    const cards=expandBintvEventCards(payload, null, null, Date.parse('2026-12-02T09:00:00Z'));
    const players=resolveBintvEventPlayers(payload,'event-chelsea-vs-arsenal-20261202');
    expect(cards).toHaveLength(2);
    expect(cards.map(x=>x.title)).toEqual(['Chelsea Vs Arsenal · English HD','Chelsea Vs Arsenal · French HD']);
    expect(cards[0].key).not.toBe(cards[1].key);
    for (let i=0;i<2;i++) {
      const parsed=parsePrivateCockpitParams(new URL(buildPrivateCockpitHref(cards[i]),'https://site.example').search);
      expect(parsed?.id).toBe(`event-chelsea-vs-arsenal-20261202--src-${bintvPlayerKey(players[i].url)}`);
    }
    expect(expandBintvEventCards({matches:[{...event,event_name:'Formula 1'}]},null,null,Date.parse('2026-12-02T09:00:00Z'))).toHaveLength(2);
  });

  it('resolves BinTV event links to the provider player, not the event landing page', () => {
    const event={event_name:'Chelsea Vs Arsenal',Category:'Soccer',status:'LIVE',eventInfo:{teamA:'Chelsea',teamB:'Arsenal',eventName:'Premier League',startTime:'02/12/2026 03:30:00 PM'},streams:[{stream_url:'https://cdn.example/live.mpd',kid:'11111111111111111111111111111111',key:'22222222222222222222222222222222'}]};
    const id='event-chelsea-vs-arsenal-20261202';
    const url=resolveBintvEventPlayer({matches:[event]},id)!;
    expect(url).toMatch(/^https:\/\/bintvapp1\.pages\.dev\/player\/\?d=/);
    const inner=new URL(url);
    const data=JSON.parse(atob(inner.searchParams.get('d')!.replace(/-/g,'+').replace(/_/g,'/')));
    expect(data.u).toBe('https://cdn.example/live.mpd');
    expect(data.k).toBe(event.streams[0].kid); expect(data.s).toBe(event.streams[0].key);
    expect(resolveBintvEventPlayer({matches:[{...event,status:'FINISHED'}]},id)).toBeNull();
    expect(resolveBintvEventPlayer({matches:[{...event,streams:[{stream_url:'https://127.0.0.1/live.mpd'}]}]},id)).toBeNull();
    expect(resolveBintvEventPlayer({matches:[event]},'event-../../bad')).toBeNull();
    expect(resolveBintvEventPlayer({matches:[]},id)).toBeNull();
  });

  it('exposes each valid BinTV event source independently', () => {
    const event={event_name:'Chelsea Vs Arsenal',Category:'Soccer',status:'LIVE',eventInfo:{teamA:'Chelsea',teamB:'Arsenal',eventName:'Premier League',startTime:'02/12/2026 03:30:00 PM'},streams:[
      {channel_name:'English HD',stream_url:'https://cdn.example/first.mpd'},
      {channel_name:'French HD',stream_url:'https://cdn.example/second.mpd'},
      {channel_name:'Bad URL',stream_url:'https://127.0.0.1/secret.mpd'},
      {channel_name:'Duplicate',stream_url:'https://cdn.example/first.mpd'},
    ]};
    const players=resolveBintvEventPlayers({matches:[event]},'event-chelsea-vs-arsenal-20261202');
    expect(players.map(x=>x.label)).toEqual(['English HD','French HD']);
    expect(players[0].url).not.toBe(players[1].url);
    expect(resolveBintvEventPlayers({matches:[]},'event-chelsea-vs-arsenal-20261202')).toEqual([]);
  });

  it('merges No Delay and TimStreams only for the same teams and kickoff', () => {
    const event={event_name:'Chelsea Vs Crystal Palace',Category:'Soccer',status:'LIVE',eventInfo:{teamA:'Chelsea',teamB:'Crystal Palace',eventName:'Premier League',startTime:'02/12/2026 09:30:00 PM'},streams:[{channel_name:'Main HD',stream_url:'https://cdn.example/main.mpd'}]};
    const start=Date.parse('2026-12-02T15:30:00Z');
    const nd={data:{good:{homeTeamName:'Crystal Palace FC',awayTeamName:'Chelsea',matchTime:start/1000,matchStatus:2,videoUrl:'https://cdn.example/delay.m3u8'},wrong:{homeTeamName:'Chelsea',awayTeamName:'Arsenal',matchTime:start/1000,matchStatus:2,videoUrl:'https://cdn.example/wrong.m3u8'}}};
    const tim={events:[{name:'Crystal Palace vs Chelsea',time:'2026-12-02T15:30:00Z',streams:[{name:'Tim Live',url:'https://ehgembxe.cfd/tim-123'}]},{name:'Chelsea vs Arsenal',time:'2026-12-02T15:30:00Z',streams:[{name:'Wrong',url:'https://ehgembxe.cfd/wrong'}]}]};
    const players=resolveBintvEventPlayers({matches:[event]},'event-chelsea-vs-crystal-palace-20261202',nd,tim);
    expect(players.map(p=>p.label)).toEqual(['Tim Live','Main HD','NO DELAY 1 · iOS']);
    const inner=new URL(players[2].url);
    expect(inner.origin+inner.pathname).toBe('https://bintvapp1.pages.dev/player/');
    expect(JSON.parse(atob(inner.searchParams.get('d')!.replace(/-/g,'+').replace(/_/g,'/'))).u).toBe('https://cdn.example/delay.m3u8');
  });

  it('fetches BinTV independently from other providers', async () => {
    const id = btoa('https://ehgembxe.cfd/bintv/test-123').replace(/=/g, '');
    const mockFetch: typeof fetch = async input => {
      if (String(input).includes('source=bintv')) return new Response(JSON.stringify({channels:[{url:'game',name:'Game',streams:[{name:'HD',url:'https://ehgembxe.cfd/game-123'}]}]}), {status:200});
      throw new Error('offline');
    };
    const result = await fetchAllOtherStreams({fetchImpl:mockFetch});
    expect(result.providerOk.bintv).toBe(true);
    expect(result.counts.bintv).toBe(1);
  });

  it('allows BinTV to respond after the normal provider timeout', async () => {
    vi.useFakeTimers();
    try {
      const mockFetch: typeof fetch = (input, init) => {
        if (!String(input).includes('source=bintv')) return Promise.reject(new Error('offline'));
        return new Promise<Response>((resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          setTimeout(() => resolve(new Response(JSON.stringify({channels: []}), {status:200})), 9500);
        });
      };
      const pending = fetchAllOtherStreams({fetchImpl:mockFetch, skipRacingLap:true});
      await vi.advanceTimersByTimeAsync(9500);
      const result = await pending;
      expect(result.providerOk.bintv).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it('adds live and scheduled Aura Sports events via the player-only embed', () => {
    const items = parseAuraEvents([{ category_name: 'nfl', schedule: [
      { id: 'espn-123', title: 'Team A at Team B', league_name: 'NFL', status: 'live', date: 1794751200000, thumbnail: 'https://auracdn.pages.dev/espn-123.png', teams:{home:{badge:'https://a.espncdn.com/a.png'},away:{badge:'https://a.espncdn.com/b.png'}}, iframeUrl: 'https://evil.test/anything' },
      { id: 'espn-456', title: 'Team C at Team D', league_name: 'NFL', status: 'scheduled', date: 1794762000000 },
      { id: 'f1-race', title: 'Formula 1 race', league_name: 'F1', status: 'live', date: 1794751200000 },
      { id: 'past', title: 'Finished game', league_name: 'NFL', status: 'finished', date: 1794751200000 },
      { id: '../bad', title: 'Bad', league_name: 'NFL', status: 'live', date: 1794751200000 },
    ] }]);
    expect(items.map(i => i.id)).toEqual(['espn-123', 'espn-456', 'f1-race']);
    expect(items[0].embedUrl).toBe('https://play.aurasportsplayer.cfd/event/espn-123');
    expect(items[0].status).toBe('live');
    expect(items[0].artwork).toBe('https://auracdn.pages.dev/espn-123.png');
    expect(items[0].teamLogos).toHaveLength(2);
    expect(items[1].status).toBe('scheduled');
    const resolved = parsePrivateCockpitParams(new URL(buildPrivateCockpitHref(items[1]), 'https://www.freef1.online').search);
    expect(resolved?.status).toBe('scheduled');
    expect(resolved?.startAt).toBe(1794762000000);
    expect(resolved?.embedUrl).toBe('https://play.aurasportsplayer.cfd/event/espn-456');
    expect(buildAuraUrls('../bad')).toBeNull();
    expect(parsePrivateCockpitParams('?s=7&id=https%3A%2F%2Fevil.example')).toBeNull();
  });

  it('fetches Aura independently of other providers', async () => {
    const mockFetch: typeof fetch = async input => {
      if (String(input).includes('aurasports.biz/api/schedule')) return new Response(JSON.stringify([{category_name:'nfl',schedule:[{id:'espn-123',title:'Team A at Team B',status:'live',date:1794751200000}]}]), {status:200});
      throw new Error('offline');
    };
    const result = await fetchAllOtherStreams({fetchImpl: mockFetch});
    expect(result.providerOk.aura).toBe(true);
    expect(result.counts.aura).toBe(1);
  });

  it('includes live ZLive channels and uses the provider player-only embed', () => {
    const items = parseZliveSports({ channels: [
      { id: 'TSN4', name: 'TSN 4', sport: 'Sports', live: true, quality: 'FHD', region: 'CA', url: 'https://evil.example/should-not-be-used' },
      { id: 'adult-swim', name: 'Adult Swim', sport: 'Kids', live: true },
      { id: 'sky-f1', name: 'Sky Sports F1', sport: 'Sports', live: true },
      { id: 'movie', name: 'Movie channel', sport: 'Entertainment', live: true },
      { id: 'offline', name: 'Offline channel', sport: 'Sports', live: false },
      { id: '../bad', name: 'Bad path', sport: 'Sports', live: true },
    ] });
    expect(items.map(item => item.title)).toEqual(['TSN 4', 'Adult Swim', 'Sky Sports F1', 'Movie channel']);
    expect(items[1].alwaysLive).toBe(true);
    expect(items[0].embedUrl).toBe('https://zlive.st/embed/TSN4');
    expect(parsePrivateCockpitParams(new URL(buildPrivateCockpitHref(items[0]), 'https://www.freef1.online').search)?.embedUrl).toBe(items[0].embedUrl);
    expect(buildZliveUrls('../bad')).toBeNull();
    expect(parsePrivateCockpitParams('?s=6&id=https%3A%2F%2Fevil.example')).toBeNull();
  });

  it('restores masked ZLive SuperSport names without changing player links', () => {
    const items = parseZliveSports({channels: [
      {id:'spersport-56', name:'S*perSport Football', sport:'Sports', live:true},
      {id:'spersport-grand', name:'S*perSports Grand Stand', sport:'Sports', live:true},
      {id:'super-normal', name:'SuperSport Rugby', sport:'Sports', live:true},
      {id:'other', name:'Other S*perSport Show', sport:'Sports', live:true},
    ]});
    expect(items.map(item => item.title)).toEqual(['SuperSport Football','SuperSport Grand Stand','SuperSport Rugby','Other S*perSport Show']);
    expect(items[0].embedUrl).toBe('https://zlive.st/embed/spersport-56');
  });

  it('does not query the retired ZLive provider', async () => {
    const requests: string[]=[];
    const result = await fetchAllOtherStreams({fetchImpl: async input => { requests.push(String(input)); throw Error('offline'); }});
    expect(requests.some(url=>url.includes('zlive.st'))).toBe(false);
    expect(result.counts.zlive).toBe(0);
    expect(result.items.some(item=>item.provider==='zlive')).toBe(false);
  });

  it('adds free TimStreams events and opens only validated provider event pages', () => {
    const parsed = parseTimstreamsEvents({ genres: [{ id: 1, name: 'Soccer' }, { id: 2, name: 'Motorsport' }], events: [
      { url: 'home-v-away', name: 'Home vs Away', genre: 1, time: '2026-11-15T09:00', streams: [{ url: 'https://example.com/player', vip: false }] },
      { url: 'f2-race', name: 'Formula 2 race', genre: 2, time: '2026-11-15T10:00', streams: [{ url: 'https://example.com/player' }] },
      { url: 'formula-1-race', name: 'Formula 1 race', genre: 2, time: '2026-11-15T10:00', streams: [{ url: 'https://example.com/player' }] },
      { url: 'premium', name: 'Premium', genre: 1, time: '2026-11-15T10:00', vip: true, streams: [{ url: 'https://example.com/player' }] },
      { url: 'secret', name: 'Premium only', genre: 1, time: '2026-11-15T10:00', streams: [{ url: 'https://example.com/player', vip: true }] },
      { url: '../admin', name: 'Invalid', genre: 1, time: '2026-11-15T10:00', streams: [{ url: 'https://example.com/player' }] },
    ] });
    expect(parsed.map(item => item.id)).toEqual(['home-v-away', 'f2-race', 'formula-1-race']);
    expect(parsed[0].startAt).toBe(Date.parse('2026-11-15T14:00:00Z'));
    expect(parseTimstreamsTime('2026-07-01T09:00')).toBe(Date.parse('2026-07-01T13:00:00Z'));
    expect(buildTimstreamsUrls('../admin')).toBeNull();
    expect(buildTimstreamsUrls('https://evil.test')).toBeNull();
    const result = parsePrivateCockpitParams(new URL(buildPrivateCockpitHref(parsed[0]), 'https://www.freef1.online').search);
    expect(result?.embedUrl).toBe('https://tim-streams.com/watch/home-v-away');
    expect(result?.startAt).toBe(parsed[0].startAt);
    expect(parsePrivateCockpitParams('?s=5&id=https%3A%2F%2Fevil.test')).toBeNull();
  });

  it('uses only the current, free and allowlisted TimStreams player without the chat page', () => {
    const payload = { item: { url: 'home-v-away', streams: [
      { url: 'https://evil.example/player' },
      { url: 'https://ehgembxe.cfd/abc-123' },
    ] } };
    expect(extractTimstreamsPlayer(payload, 'home-v-away')).toBe('https://ehgembxe.cfd/abc-123');
    expect(extractTimstreamsPlayer(payload, 'other-event')).toBeNull();
    expect(extractTimstreamsPlayer({ item: { url: 'home-v-away', vip: true, streams: payload.item.streams } }, 'home-v-away')).toBeNull();
    expect(extractTimstreamsPlayer({ item: { url: 'home-v-away', streams: [{url: 'https://ehgembxe.cfd/abc', vip: true}] } }, 'home-v-away')).toBeNull();
    expect(extractTimstreamsPlayer({ item: { url: 'home-v-away', streams: [{url: 'https://ehgembxe.cfd.evil.example/abc'}] } }, 'home-v-away')).toBeNull();
  });

  it('fetches TimStreams independently while preserving other providers on failure', async () => {
    const mockFetch: typeof fetch = async input => {
      if (String(input).includes('tim-streams.com')) return new Response(JSON.stringify({ genres: [{id: 1, name: 'Soccer'}], events: [{ url:'home-v-away', name:'Home vs Away', genre:1, time:'2026-11-15T09:00', streams:[{url:'https://example.com/player'}] }] }), { status: 200 });
      throw new Error('offline');
    };
    const result = await fetchAllOtherStreams({fetchImpl: mockFetch});
    expect(result.providerOk.timstreams).toBe(true);
    expect(result.counts.timstreams).toBe(1);
    expect(result.items.find(item => item.provider === 'timstreams')?.id).toBe('home-v-away');
  });

  it('adds only live StreamFree variants as direct embeds and round trips them to the cockpit', () => {
    const payload = { streams: [
      { name: 'Alavés vs England', category: 'soccer', league: 'Cup', stream_key: 'alavés-vs-england', sources: [
        { quality: 'FHD', url: 'https://strmfree.st/embed/soccer/alav%C3%A9s-vs-england1080p', live: true, broadcast: 'Main' },
        { quality: 'HD', url: 'https://streamfree.top/embed/soccer/alav%C3%A9s-vs-england720p2', live: true, broadcast: 'Alternate' },
        { quality: 'HD', url: 'https://strmfree.st/embed/soccer/offline', live: false },
        { quality: 'HD', url: 'https://evil.example/embed/soccer/evil', live: true },
      ] },
      { name: 'Formula 1 Grand Prix', category: 'racing', stream_key: 'f1-race', sources: [
        { url: 'https://strmfree.st/embed/racing/f1-race1080p', live: true },
      ] },
      { name: 'Waiting match', category: 'soccer', sources: [] },
    ] };
    const items = parseStreamfreeStreams(payload);
    expect(items).toHaveLength(3);
    expect(items.map(item => item.title)).toEqual(['Alavés vs England · Main', 'Alavés vs England · Alternate', 'Formula 1 Grand Prix']);
    for (const item of items) {
      expect(item.provider).toBe('strmfree');
      expect(item.embedUrl).toMatch(/^https:\/\/(strmfree\.st|streamfree\.top)\/embed\//);
      expect(item.embedUrl).toBe(item.fallbackUrl);
      const resolved = parsePrivateCockpitParams(new URL(buildPrivateCockpitHref(item), 'https://www.freef1.online').search);
      expect(resolved?.embedUrl).toBe(item.embedUrl);
      expect(resolved?.fallbackUrl).toBe(item.embedUrl);
      expect(resolved?.embedUrl).not.toContain('/api/stream/');
    }
    expect(buildStreamfreeUrls('soccer/match', 'evil.example')).toBeNull();
    expect(buildStreamfreeUrls('soccer/../admin')).toBeNull();
    expect(buildStreamfreeUrls('racing/f1-race')?.embedUrl).toBe('https://strmfree.st/embed/racing/f1-race');
    expect(parsePrivateCockpitParams('?s=4&id=soccer%2Fmatch&host=evil.example')).toBeNull();
  });

  it('reads StreamFree catalogue iframe and live additional sources, including F1', () => {
    const now=Date.parse('2026-11-07T12:00:00Z');
    const streams=[
      {name:'Real Madrid vs Sociedad', category:'soccer', league:'La Liga', match_timestamp:Math.floor(now/1000)-60, iframe:'https://strmfree.st/embed/soccer/real-madrid1080p', additional_sources:[{quality:'FHD',url:'https://strmfree.st/embed/soccer/real-madrid1080p2',live:true},{quality:'HD',url:'https://strmfree.st/embed/soccer/offline',live:false},{url:'https://evil.example/embed/soccer/no',live:true}]},
      {name:'Upcoming match',category:'soccer',match_timestamp:Math.floor(now/1000)+3600,iframe:'https://strmfree.st/embed/soccer/upcoming'},
      {name:'Sky Sports F1',category:'racing',league:'F1',iframe:'https://strmfree.st/embed/racing/skyf11080p'},
      {name:'Spoof',category:'soccer',iframe:'https://strmfree.st.evil.example/embed/soccer/test'},
    ];
    const items=parseStreamfreeStreams({streams},now);
    expect(items).toHaveLength(4);
    expect(items[0].tag).toContain('Status unverified');
    expect(items[0].embedUrl).toBe('https://strmfree.st/embed/soccer/real-madrid1080p');
    expect(items[1].embedUrl).toBe('https://strmfree.st/embed/soccer/real-madrid1080p2');
    expect(items[2].status).toBe('scheduled');
    expect(items[3].title).toBe('Sky Sports F1');
    expect(items.filter(isDirectoryLive)).toHaveLength(3);
    expect(parsePrivateCockpitParams(new URL(buildPrivateCockpitHref(items[0]),'https://www.freef1.online').search)?.embedUrl).toBe(items[0].embedUrl);
  });

  it('fetches StreamFree independently without interrupting the other providers', async () => {
    const mockFetch: typeof fetch = async (input) => {
      if (String(input).includes('strmfree.st')) return new Response(JSON.stringify({ streams: [{
        name: 'Tennis final', category: 'tennis', stream_key: 'final', sources: [{ live: true, quality: 'FHD', url: 'https://strmfree.st/embed/tennis/final1080p' }],
      }] }), { status: 200 });
      throw new Error('other provider offline');
    };
    const result = await fetchAllOtherStreams({ fetchImpl: mockFetch });
    expect(result.providerOk.strmfree).toBe(true);
    expect(result.counts.strmfree).toBe(1);
    expect(result.items.find(item => item.provider === 'strmfree')?.embedUrl).toBe('https://strmfree.st/embed/tennis/final1080p');
  });

  it('identifies Formula 1 channels for embdlol while including all HD feeds in the directory', () => {
    expect(isEmbdlolF1Channel('f1friuhd')).toBe(true);
    expect(isEmbdlolF1Channel('f1mexicofullhd1')).toBe(true);
    expect(isEmbdlolF1Channel('F1 - Las Vegas - Race - Sky')).toBe(true);
    expect(isEmbdlolF1Channel('Formula 1 Qatar Grand Prix')).toBe(true);
    expect(isEmbdlolF1Channel('Sky Sports F1')).toBe(true);
    expect(isEmbdlolF1Channel('fullhd1')).toBe(true);
    for (const name of ['skyf1', 'skyf1uhd', 'f1atvp', 'daznf1', 'skyf1de', 'skyf1it', 'DZNf1', 'DEUF1', 'ESPF1', 'ITAF1', 'ATVF1', 'UHDF1', '506F1']) expect(isEmbdlolF1Channel(name), name).toBe(true);
    expect(isEmbdlolF1Channel('SkyMainEvent')).toBe(false);

    expect(isEmbdlolF1Channel('ufc310main')).toBe(false);
    expect(isEmbdlolF1Channel('f2monacofullhd1')).toBe(false);
    expect(isEmbdlolF1Channel('Formula 3 Feature Race')).toBe(false);
    expect(isEmbdlolF1Channel('MotoGP Catalan Grand Prix')).toBe(false);

    const parsed = parseEmbdlolStruct({
      code: 200,
      channels: [
        { id: '11111111-2222-3333-4444-555555555555', channelname: 'f1vegasuhd' },
        { id: '22222222-3333-4444-5555-666666666666', channelname: 'ufc310main' },
        { id: '33333333-4444-5555-6666-777777777777', channelname: 'f2monacofullhd1' },
      ],
    });

    expect(parsed.map((item) => item.id)).toEqual([
      '11111111-2222-3333-4444-555555555555',
      '22222222-3333-4444-5555-666666666666',
      '33333333-4444-5555-6666-777777777777',
    ]);
    expect(parsed[0]?.category).toBe('Formula 1');
    expect(parsed[1]?.embedUrl).toBe(
      'https://realembeds.xyz/embed/22222222-3333-4444-5555-666666666666',
    );
    expect(parsed[1]?.fallbackUrl).toBe(
      'https://embdlol.st/embed/22222222-3333-4444-5555-666666666666',
    );
    // Bare generic keys stay Live Channel and known F1 aliases render clean titles.
    const aliasParsed = parseEmbdlolStruct({
      channels: [
        { id: 'aaaa1111', channelname: 'fullhd1' },
        { id: 'aaaa2222', channelname: '4k' },
        { id: 'aaaa3333', channelname: 'F1SkyF1HD' },
        { id: 'aaaa4444', channelname: 'f1skynz' },
        { id: 'aaaa5555', channelname: 'skyf1sd' },
        { id: 'aaaa6666', channelname: 'f1deu' },
      ],
    });
    expect(aliasParsed.map(i => [i.title, i.category])).toEqual([
      ['Fullhd 1', 'Live Channel'],
      ['4K', 'Live Channel'],
      ['Sky Sports F1', 'Formula 1'],
      ['Sky NZ · F1', 'Formula 1'],
      ['Sky Sports F1', 'Formula 1'],
      ['F1 · German', 'Formula 1'],
    ]);
  });

  it('categorises the current EMB broadcaster and MotoGP channels correctly', () => {
    const names = ['TNT Sports 2', 'ABC NY', 'SkyMotoIT', 'DAZN ES MotoGP'];
    const parsed = parseEmbdlolStruct({channels:names.map((channelname, i) => ({id:`channel-${i}`,channelname}))});
    expect(parsed.map(item => item.title)).toEqual(['TNT Sports 2','ABC NY','Sky Moto · Italy','DAZN ES MotoGP']);
    expect(parsed.map(item => item.category)).toEqual(['Live Channel','Live Channel','Motorsport','Motorsport']);
    expect(parsed.map(item => streamCategory(item.category,item.title))).toEqual(['Sports','Sports','Motorsport','Motorsport']);
  });

  it('formats current EMB channel keys without merging feeds, including F1 feeds', () => {
    const names = ['tnt2', 'mgpthree', 'mgpes', 'mgpde', 'skyitevent1', 'Supercars 506', 'Supercars UHD', 'Everton vs Liverpool', 'SkyF1', 'DEUF1'];
    const parsed = parseEmbdlolStruct({ channels: names.map((channelname, i) => ({ id: `channel-${i}`, channelname })) });
    expect(parsed.map(item => item.title)).toEqual([
      'TNT 2', 'MotoGP · Feed 3', 'MotoGP · Spanish', 'MotoGP · German',
      'Sky Italy · Event 1', 'Supercars 506', 'Supercars UHD', 'Everton vs Liverpool',
      'Sky Sports F1', 'Sky F1 · German',
    ]);
    expect(parsed.slice(1, 4).map(item => item.category)).toEqual(['Motorsport', 'Motorsport', 'Motorsport']);
    expect(parsed.slice(5, 7).map(item => item.category)).toEqual(['Motorsport', 'Motorsport']);
    expect(parsed.slice(8, 10).map(item => item.category)).toEqual(['Formula 1', 'Formula 1']);
    expect(parsed[6]?.tag).toBe('4K UHD');
    expect(new Set(parsed.map(item => item.key)).size).toBe(parsed.length);
    expect(parsed[2]?.embedUrl).toBe('https://realembeds.xyz/embed/channel-2');
    expect(parsed[2]?.fallbackUrl).toBe('https://embdlol.st/embed/channel-2');
    expect(parseEmbdlolStruct({ channels: [{ id: 'feed-123', channelname: 'MGP_ES' }] })[0]?.title).toBe('MotoGP · Spanish');
  });

  it('returns only live HD PPV streams including F1 and expands distinct HD substreams', () => {
    const nowSec = 1_794_236_700;
    const parsed = parsePpvStreams(
      {
        timestamp: nowSec,
        streams: [
          {
            category: 'Motorsports',
            streams: [
              {
                id: 1,
                name: 'Formula 1 Las Vegas Grand Prix',
                tag: 'F1',
                uri_name: 'f1/2026/vegas/sky',
                starts_at: nowSec - 600,
                ends_at: nowSec + 7200,
                always_live: 0,
                iframe: 'https://taifood-blog.asia/embed/f1/2026/vegas/sky',
                viewers: '400',
              },
            ],
          },
          {
            category: 'American Football',
            streams: [
              {
                id: 2,
                name: 'NFL Network',
                tag: '24/7 channel',
                uri_name: 'nfl-network',
                always_live: 1,
                iframe: 'https://taifood-blog.asia/embed/nfl-network',
                viewers: '26',
                substreams: [
                  {
                    id: 20,
                    name: 'NFL Network',
                    uri_name: 'nfl-network_540p',
                    source_tag: 'SD | NFL Network',
                    iframe: 'https://taifood-blog.asia/embed/nfl-network_540p',
                  },
                ],
              },
              {
                id: 3,
                name: 'Bills at Vikings',
                tag: 'NFL',
                uri_name: 'nfl/2026-11-09/buf-min',
                starts_at: nowSec - 300,
                ends_at: nowSec + 7200,
                always_live: 0,
                iframe: 'https://taifood-blog.asia/embed/nfl/2026-11-09/buf-min',
                viewers: '85',
                substreams: [
                  {
                    id: 31,
                    name: 'Bills at Vikings',
                    uri_name: 'nfl/2026-11-09/buf-min/skycast',
                    source_tag: 'HD | SkyCast',
                    iframe: 'https://taifood-blog.asia/embed/nfl/2026-11-09/buf-min/skycast',
                  },
                ],
              },
              {
                id: 4,
                name: 'Future Game Tomorrow',
                tag: 'NFL',
                uri_name: 'nfl/2026-11-10/nyg-dal',
                starts_at: nowSec + 86_400,
                ends_at: nowSec + 93_600,
                always_live: 0,
                iframe: 'https://taifood-blog.asia/embed/nfl/2026-11-10/nyg-dal',
                viewers: '0',
              },
            ],
          },
        ],
      },
      'https://admin.freef1.online',
      nowSec,
    );

    expect(parsed.map((item) => item.id)).toEqual([
      'f1/2026/vegas/sky',
      'nfl/2026-11-09/buf-min',
      'nfl/2026-11-09/buf-min/skycast',
      'nfl-network',
    ]);
    const nflNet = parsed.find((i) => i.id === 'nfl-network')!;
    expect(nflNet.embedUrl).toBe(
      'https://taifood-blog.asia/embed/nfl-network',
    );
    const liveGame = parsed.find((i) => i.id === 'nfl/2026-11-09/buf-min')!;
    expect(liveGame.embedUrl).toBe('https://taifood-blog.asia/embed/nfl/2026-11-09/buf-min');
  });

  it('returns live Weelo streams including F1 and F1 shows', () => {
    const parsed = parseWeeloEvents(
      {
        events: [
          {
            id: 'ev-f1',
            name: 'F1 Race',
            series: 'Formula 1',
            series_key: 'f1',
            live: true,
            channels: [{ name: 'Sky', stream: 'f1stream1234', lang: 'en' }],
          },
          {
            id: 'ev-show',
            name: 'Pre-Race Show',
            series: 'Show',
            series_key: 'show',
            live: true,
            channels: [{ name: 'F1TV', stream: 'showstream12', lang: 'en' }],
          },
          {
            id: 'ev-f2-live',
            name: 'F2 Feature Race',
            series: 'Formula 2',
            series_key: 'f2',
            live: false,
            channels: [
              { name: 'World Feed', stream: 'f2worldfeed99', lang: 'en' },
              { name: 'Spanish', stream: 'f2espfeed8888', lang: 'es' },
            ],
          },
          {
            id: 'ev-f3-off',
            name: 'F3 Sprint Race',
            series: 'Formula 3',
            series_key: 'f3',
            live: false,
            channels: [{ name: 'World Feed', stream: 'f3offline777', lang: 'en' }],
          },
        ],
      },
      {
        events: [
          { id: 'ev-f2-live', live: true, done: false },
          { id: 'ev-f3-off', live: false, done: true },
        ],
      },
    );

    expect(parsed.map((item) => item.id)).toEqual(['f1stream1234', 'showstream12', 'f2worldfeed99', 'f2espfeed8888']);
    expect(parsed[0]?.category).toBe('Formula 1');
    expect(parsed[2]?.embedUrl).toBe(
      'https://weellz.live/beta?stream=f2worldfeed99',
    );
    expect(parsed[2]?.fallbackUrl).toBe('https://weellz.live/beta?stream=f2worldfeed99');
  });

  it('round-trips private cockpit URLs safely including F1 and blocks untrusted hosts', () => {
    const [sample] = parsePpvStreams(
      {
        timestamp: 1_794_236_700,
        streams: [
          {
            category: 'Cricket',
            streams: [
              {
                id: 99,
                name: 'Willow',
                tag: '24/7 channel',
                uri_name: '247-willow',
                always_live: 1,
                iframe: 'https://taifood-blog.asia/embed/247-willow',
                viewers: '24',
              },
            ],
          },
        ],
      },
      'https://admin.freef1.online',
      1_794_236_700,
    );

    const href = buildPrivateCockpitHref(sample!);
    expect(href.startsWith('/private-cockpit?')).toBe(true);
    expect(href).not.toMatch(/ppv|embdlol|weelo/i);

    const resolved = parsePrivateCockpitParams(href.split('?')[1] || '');
    expect(resolved).not.toBeNull();
    expect(resolved?.provider).toBe('ppv');
    expect(resolved?.title).toBe('Willow');
    expect(resolved?.stagePath).toBe('freef1://live/other/willow');
    expect(resolved?.stagePath).not.toMatch(/ppv|embdlol|weelo/i);
    expect(resolved?.embedUrl).toBe(
      'https://taifood-blog.asia/embed/247-willow',
    );

    expect(parsePrivateCockpitParams('s=2&id=f1/2026/vegas/sky&title=Formula+1')?.embedUrl).toBe('https://taifood-blog.asia/embed/f1/2026/vegas/sky');
    expect(parsePrivateCockpitParams('s=2&id=247-willow&host=http://localhost:3000')).toBeNull();
    expect(parsePrivateCockpitParams('s=unknown&id=abc12345')).toBeNull();
    expect(isFormula1Text('Formula 2 Feature Race')).toBe(false);
    expect(isFormula1Text('Formula 1 Las Vegas Grand Prix')).toBe(true);
  });

  it('aggregates upstream providers resiliently even when one provider fails', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('embdlol')) throw new Error('network timeout');
      if (url.includes('api.ppv.st')) {
        return new Response(
          JSON.stringify({
            timestamp: 1_794_236_700,
            streams: [
              {
                category: 'Golf',
                streams: [
                  {
                    id: 10,
                    name: 'Sky Sports Golf',
                    tag: '24/7 channel',
                    uri_name: 'sky-sports-golf',
                    always_live: 1,
                    iframe: 'https://taifood-blog.asia/embed/sky-sports-golf',
                    viewers: '7',
                  },
                ],
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ events: [] }), { status: 200 });
    };

    const res = await fetchAllOtherStreams({ fetchImpl: mockFetch });
    expect(res.providerOk.embdlol).toBe(false);
    expect(res.providerOk.ppv).toBe(true);
    expect(res.counts.ppv).toBe(1);
    // The one PPV feed, plus RacingLap's archive channel, which is listed whatever the providers do.
    expect(res.counts.weelo).toBe(1);
    expect(res.counts.all).toBe(2);
    expect(res.items.filter(item => item.key === RACINGLAP_ARCHIVE.key)).toEqual([RACINGLAP_ARCHIVE]);
  });
});

it('discovers live RacingLap series and shows including F1, preserves player URL and excludes upcoming', () => {
  const event=(key:string, name:string, state='live')=>({id:key,series:{key,name},session:key==='show'?'F1 Pre-Race Show':'Race',weekend:'Las Vegas',state,channels:[{name:'World Feed',language:'en',embed:'https://weellz.live/beta?stream=abcdef123'}]});
  const result=parseRacingLapOther({api:'racinglap',version:1,events:[event('f1','Formula 1'),event('f2','Formula 2'),event('f1a','F1 Academy'),event('show','Show'),event('indycar','IndyCar','upcoming'),{...event('evil','Other'),channels:[{name:'bad',embed:'https://weellz.live.evil.test/beta?stream=abcd'}]}]});
  expect(result.map(i=>i.category)).toEqual(['Formula 1','Formula 2','F1 Academy','Shows']);
  expect(result.every(i=>i.embedUrl==='https://weellz.live/beta?stream=abcdef123')).toBe(true);
  for (const item of result) expect(parsePrivateCockpitParams(new URL(buildPrivateCockpitHref(item),'https://example.test').search)?.embedUrl).toBe(item.embedUrl);
  expect(()=>parseRacingLapOther({events:[]})).toThrow();
});
it('uses one RacingLap API request and falls back to old sources only on failure', async () => {
  const requests:string[]=[];
  const make=async (fail:boolean)=>fetchAllOtherStreams({fetchImpl:async input=>{const u=String(input);requests.push(u);if(u.includes('/api/v1/streams.json') && u.includes('racinglap.net')) {if(fail) throw Error('offline');return new Response(JSON.stringify({api:'racinglap',version:1,events:[]}));} if(u.includes('weelo.live/players/events.json'))return new Response(JSON.stringify({events:[]}));throw Error('offline');}});
  let result=await make(false);expect(result.providerOk.weelo).toBe(true);expect(requests.filter(u=>u.includes('racinglap.net/api/v1/streams')).length).toBe(1);expect(requests.some(u=>u.includes('weelo.live/players/events'))).toBe(false);expect(requests.some(u=>u.includes('racinglap.net/api/status'))).toBe(false);
  requests.length=0;result=await make(true);expect(result.providerOk.weelo).toBe(true);expect(requests.some(u=>u.includes('weelo.live/players/events'))).toBe(true);
});

it('pairs each PPV HD source with its own listed SD source', () => {
  const data={timestamp:1900000000,streams:[{category:'Football',always_live:true,streams:[{name:'Example',uri_name:'example',iframe:'https://taifood-blog.asia/embed/example',source_tag:'HD | Main',substreams:[{uri_name:'example_540p',iframe:'https://taifood-blog.asia/embed/example_540p',source_tag:'SD | Main'},{name:'Example',uri_name:'example/alt',iframe:'https://taifood-blog.asia/embed/example/alt',source_tag:'HD | Alt'},{uri_name:'example/alt_540p',iframe:'https://taifood-blog.asia/embed/example/alt_540p',source_tag:'SD | Alt'}]}]}]};
  const dupHost = parsePpvStreams({timestamp:1900000000,streams:[{category:'Football',always_live:true,streams:[
    {name:'Host A',uri_name:'same-slug',iframe:'https://taifood-blog.asia/embed/same-slug'},
    {name:'Host B',uri_name:'same-slug',iframe:'https://ppv.st/embed/same-slug'},
  ]}]});
  expect(dupHost).toHaveLength(2);
  expect(new Set(dupHost.map(x => x.key)).size).toBe(2);
  expect(dupHost.map(x => x.key)).toEqual(['ppv:taifood-blog.asia/same-slug', 'ppv:ppv.st/same-slug']);
  const cards=parsePpvStreams(data);
  expect(cards).toHaveLength(2);
  for(const card of cards) {
    expect(card.ppvHasSd).toBe(true);
    const resolved=parsePrivateCockpitParams(new URL(buildPrivateCockpitHref(card),'https://example.org').search);
    expect(resolved?.ppvSdUrl).toBe(`https://taifood-blog.asia/embed/${card.id}_540p`);
  }
  data.streams[0].streams[0].substreams[0].iframe='https://evil.test/embed/example_540p';
  const main=parsePpvStreams(data).find(x=>x.id==='example')!;
  expect(main.ppvHasSd).toBe(false);
  expect(parsePrivateCockpitParams(new URL(buildPrivateCockpitHref(main),'https://example.org').search)?.ppvSdUrl).toBeUndefined();
  expect(parsePrivateCockpitParams('?s=2&id=example&host=localhost&sd=1')).toBeNull();
});
